import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Leaf, Droplets, Sun, Calendar, BookOpen, Settings, 
  Plus, Check, ChevronRight, Lock, TrendingUp, AlertCircle, 
  Thermometer, Wind, Search, Star, DollarSign, X,
  ArrowRight, Sprout, Smartphone, Menu, MessageCircle, Send, Sparkles, Loader
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, doc, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, collection } from 'firebase/firestore';


// --- ENVIRONMENT SETUP (Placeholders for Canvas/Deployment) ---
// These variables are provided by the Canvas environment for testing.
// For production, you will replace the use of these with standard environment variables (details below).
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = JSON.parse(typeof __firebase_config !== 'undefined' ? __firebase_config : '{}');
const apiKey = ""; // Canvas provides this dynamically if empty, but you will use your own in production.
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Global instances
let app, db, auth;
let isAppInit = false; // Flag to ensure init only runs once

// --- GEMINI API SETUP ---
const MAX_RETRIES = 3;
const BASE_DELAY = 1000;

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Utility to safely parse JSON, ensuring the model returns valid structure
function safeParseJson(jsonString) {
    try {
        const parsed = JSON.parse(jsonString);
        return parsed;
    } catch (e) {
        console.error("Failed to parse JSON string from AI:", e);
        // Fallback for models that might wrap JSON in markdown blocks
        const jsonMatch = jsonString.match(/```json\s*([\s\S]*?)\s*```/);
        if (jsonMatch && jsonMatch[1]) {
            try {
                return JSON.parse(jsonMatch[1]);
            } catch (e2) {
                console.error("Failed to parse JSON after markdown extraction:", e2);
            }
        }
        return null;
    }
}

async function generateGeminiContent(prompt, systemPrompt = "You are a helpful assistant.", isJson = false) {
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: isJson 
          ? { 
              responseMimeType: "application/json", 
              responseSchema: { 
                  type: "OBJECT", 
                  properties: { 
                      tasks: { 
                          type: "ARRAY", 
                          items: { 
                              type: "OBJECT", 
                              properties: { 
                                  day: { "type": "STRING", "description": "e.g., 'Day 1'" }, 
                                  title: { "type": "STRING", "description": "Short task name" }, 
                                  type: { "type": "STRING", "enum": ["water", "feed", "check", "prune", "environment"] } 
                              } 
                          } 
                      } 
                  } 
              } 
            }
          : {}
      };

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );

      if (response.status === 429 && i < MAX_RETRIES - 1) {
        const backoffTime = BASE_DELAY * Math.pow(2, i) + Math.random() * 1000;
        await delay(backoffTime);
        continue;
      }
      
      if (!response.ok) throw new Error(`Gemini API Error: ${response.statusText}`);
      
      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      
      if (isJson) {
          return safeParseJson(text);
      }
      return text || "No response generated.";

    } catch (error) {
      console.error(`Attempt ${i + 1} failed:`, error);
      if (i === MAX_RETRIES - 1) {
        return isJson ? null : "Sorry, I couldn't connect to the Grow Genius network. Please try again.";
      }
      const backoffTime = BASE_DELAY * Math.pow(2, i) + Math.random() * 1000;
      await delay(backoffTime);
    }
  }
}
// --- END GEMINI API SETUP ---


// --- FIREBASE UTILITIES & HELPERS ---
const getCollectionPath = (userId, collectionName) => {
    return `artifacts/${appId}/users/${userId}/${collectionName}`;
};

// --- COMPONENT: TOAST NOTIFICATION ---
const Toast = ({ message, type, onClose }) => {
    useEffect(() => {
        const timer = setTimeout(() => onClose(), 3000);
        return () => clearTimeout(timer);
    }, [onClose]);

    const colors = {
        success: 'bg-emerald-600',
        error: 'bg-red-600',
        info: 'bg-indigo-600',
    };

    return (
        <div className={`fixed top-4 left-1/2 transform -translate-x-1/2 ${colors[type] || colors.info} text-white px-4 py-3 rounded-xl shadow-xl z-[100] transition-all duration-300 animate-in fade-in-0 slide-in-from-top-4`}>
            {message}
        </div>
    );
};


// --- COMPONENT: BUTTON ---
const Button = ({ children, onClick, variant = 'primary', className = '', icon: Icon, disabled = false, isLoading = false, type = 'button' }) => {
  const baseStyle = "flex items-center justify-center px-4 py-3 rounded-2xl font-medium transition-all duration-300 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed";
  const variants = {
    primary: "bg-emerald-500 text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-400",
    secondary: "bg-zinc-800 text-zinc-200 hover:bg-zinc-700",
    ghost: "bg-transparent text-zinc-400 hover:text-white",
    outline: "border border-zinc-700 text-zinc-300 hover:border-zinc-500",
    danger: "bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20",
    premium: "bg-gradient-to-r from-amber-200 to-yellow-500 text-black shadow-lg shadow-amber-500/20 border border-amber-300/50",
    ai: "bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 text-white shadow-lg shadow-purple-500/20 border border-purple-400/30"
  };

  return (
    <button 
      type={type}
      onClick={onClick} 
      disabled={disabled || isLoading}
      className={`${baseStyle} ${variants[variant]} ${className}`}
    >
      {isLoading ? <Loader size={18} className="animate-spin mr-2"/> : Icon && <Icon size={18} className="mr-2" />}
      {children}
    </button>
  );
};

// --- COMPONENT: CARD ---
const Card = ({ children, className = '', onClick }) => {
    return (
        <div 
            onClick={onClick}
            className={`bg-zinc-900/60 backdrop-blur-xl border border-white/5 rounded-3xl p-5 ${onClick ? 'cursor-pointer hover:bg-zinc-800/60 transition-colors' : ''} ${className}`}
        >
            {children}
        </div>
    );
};

// --- COMPONENT: PREMIUM LOCK ---
const PremiumLock = ({ isPremium, onUnlock }) => {
  if (isPremium) return null;
  return (
    <div className="absolute inset-0 bg-zinc-950/80 backdrop-blur-sm flex flex-col items-center justify-center z-10 rounded-3xl p-6 text-center">
      <div className="w-12 h-12 rounded-full bg-gradient-to-tr from-amber-300 to-yellow-600 flex items-center justify-center mb-3 shadow-lg shadow-amber-500/20">
        <Lock className="text-black" size={24} />
      </div>
      <h3 className="text-white font-bold text-lg mb-1">Canopy Pro</h3>
      <p className="text-zinc-400 text-sm mb-4">Unlock advanced metrics, unlimited plants, and AI consulting.</p>
      <Button variant="premium" onClick={onUnlock}>Unlock for $4.99</Button>
    </div>
  );
};

// --- COMPONENT: TAB BAR ---
const TabBar = ({ activeTab, onTabChange, onAIChatOpen }) => {
  const tabs = [
    { id: 'dashboard', icon: Leaf, label: 'Garden' },
    { id: 'schedule', icon: Calendar, label: 'Tasks' },
    { id: 'research', icon: BookOpen, label: 'Wiki' },
    { id: 'settings', icon: Settings, label: 'More' },
  ];

  return (
    <div className="fixed bottom-0 left-0 right-0 bg-zinc-950/90 backdrop-blur-lg border-t border-white/5 pb-safe pt-2 px-6 flex justify-between items-center z-50">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onTabChange(tab.id)}
          className={`flex flex-col items-center p-2 transition-all duration-300 ${
            activeTab === tab.id ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <tab.icon size={24} strokeWidth={activeTab === tab.id ? 2.5 : 2} className={activeTab === tab.id ? 'drop-shadow-glow' : ''} />
          <span className="text-[10px] font-medium mt-1">{tab.label}</span>
        </button>
      ))}
       <button 
          onClick={onAIChatOpen} 
          className="absolute left-1/2 -translate-x-1/2 -top-6 w-14 h-14 rounded-full bg-gradient-to-r from-purple-500 to-indigo-600 flex items-center justify-center shadow-xl shadow-purple-900/50 hover:scale-105 transition-transform"
        >
          <Sparkles size={24} className="text-white fill-white/20"/>
      </button>
    </div>
  );
};

// --- AI CHAT MODAL ---
const AIChatModal = ({ onClose }) => {
    const [messages, setMessages] = useState([
        { role: 'ai', text: "Greetings, grower. I am the Grow Genius. How are your plants looking today? I can help with deficiencies, lighting, or harvesting." }
    ]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const messagesEndRef = useRef(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(scrollToBottom, [messages]);

    const handleSend = async () => {
        if (!input.trim() || loading) return;
        
        const userMsg = { role: 'user', text: input };
        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setLoading(true);

        // Build history context (last 6 messages)
        const history = messages.slice(-6).map(m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join('\n');
        const prompt = `Conversation history:\n${history}\nUser: ${input}\nAnswer as a master cannabis grower. Be concise, scientific but accessible, and encouraging. Use emojis sparingly.`;

        const aiText = await generateGeminiContent(
            prompt, 
            "You are Canopy's AI Grow Genius. You specialize in cannabis horticulture, hydroponics, and botany. Keep answers under 80 words if possible."
        );

        setMessages(prev => [...prev, { role: 'ai', text: aiText }]);
        setLoading(false);
    };

    return (
        <div className="fixed inset-0 z-[60] bg-zinc-950 flex flex-col animate-in slide-in-from-bottom-full duration-300">
            {/* Header */}
            <div className="px-6 pt-12 pb-4 border-b border-zinc-800 bg-zinc-950 flex justify-between items-center">
                <div className="flex items-center">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center mr-3 shadow-lg shadow-purple-900/40">
                        <Sparkles size={20} className="text-white" />
                    </div>
                    <div>
                        <h2 className="text-white font-bold text-lg">Grow Genius</h2>
                        <span className="text-green-500 text-xs flex items-center">● Online</span>
                    </div>
                </div>
                <button onClick={onClose} className="p-2 bg-zinc-900 rounded-full text-zinc-400 hover:text-white"><X size={20}/></button>
            </div>

            {/* Chat Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map((msg, idx) => (
                    <div key={idx} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[80%] p-4 rounded-2xl text-sm leading-relaxed ${
                            msg.role === 'user' 
                            ? 'bg-emerald-500/10 text-emerald-100 rounded-tr-none border border-emerald-500/20' 
                            : 'bg-indigo-500/10 border border-indigo-500/20 text-indigo-100 rounded-tl-none'
                        }`}>
                            {msg.text}
                        </div>
                    </div>
                ))}
                {loading && (
                    <div className="flex justify-start">
                         <div className="bg-zinc-900 p-4 rounded-2xl rounded-tl-none flex items-center space-x-2">
                            <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{animationDelay: '0ms'}}></div>
                            <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{animationDelay: '150ms'}}></div>
                            <div className="w-2 h-2 bg-zinc-500 rounded-full animate-bounce" style={{animationDelay: '300ms'}}></div>
                         </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 bg-zinc-900 border-t border-zinc-800 pb-8">
                <div className="flex items-center space-x-2">
                    <input 
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                        placeholder="Ask about nutrients, lights, pests..."
                        className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white placeholder-zinc-600 focus:outline-none focus:border-indigo-500/50"
                    />
                    <button 
                        onClick={handleSend}
                        disabled={loading || !input.trim()}
                        className="bg-indigo-600 p-3 rounded-xl text-white disabled:opacity-50 hover:bg-indigo-500 transition-colors"
                    >
                        <Send size={20} />
                    </button>
                </div>
            </div>
        </div>
    );
};

// --- AUTO-PILOT GENERATOR MODAL ---
const AutoPilotModal = ({ onClose, onApply, isPremium, setToast }) => {
    const [step, setStep] = useState(1);
    const [config, setConfig] = useState({ strain: '', stage: 'Vegetative', medium: 'Soil' });
    const [loading, setLoading] = useState(false);
    const [generatedPlan, setGeneratedPlan] = useState(null);
    const [error, setError] = useState(null);

    const handleGenerate = async () => {
        setError(null);
        if (!config.strain) {
            setError("Please enter a strain name.");
            return;
        }

        if (!isPremium) {
             setError("Auto-Pilot requires Canopy Pro. Please upgrade.");
             return;
        }

        setLoading(true);
        const prompt = `Generate a 7-day care schedule for a Cannabis plant. 
        Details: Strain: ${config.strain}, Stage: ${config.stage}, Medium: ${config.medium}.`;

        const parsedResult = await generateGeminiContent(prompt, "You are a JSON generator for cannabis schedules.", true);

        setLoading(false);
        if (parsedResult && parsedResult.tasks && Array.isArray(parsedResult.tasks)) {
            setGeneratedPlan(parsedResult.tasks);
            setStep(2);
        } else {
            console.error("AI Plan Generation failed:", parsedResult);
            setError("Could not generate plan. Invalid structure from AI. Please try again or contact support.");
        }
    };

    const taskIcons = {
        water: Droplets,
        feed: DollarSign,
        check: Search,
        prune: Leaf,
        environment: Thermometer,
    };

    const taskColors = {
        water: 'text-blue-400 bg-blue-500/20',
        feed: 'text-amber-400 bg-amber-500/20',
        check: 'text-purple-400 bg-purple-500/20',
        prune: 'text-red-400 bg-red-500/20',
        environment: 'text-cyan-400 bg-cyan-500/20'
    }

    return (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
             <div className="bg-zinc-900 w-full max-w-md rounded-3xl border border-zinc-800 shadow-2xl overflow-hidden animate-in slide-in-from-bottom-10">
                
                {/* Header */}
                <div className="p-6 border-b border-zinc-800 flex justify-between items-center bg-zinc-900">
                    <div className="flex items-center space-x-3">
                         <div className="p-2 bg-amber-500/20 rounded-lg">
                            <Star className="text-amber-500 fill-amber-500" size={20} />
                         </div>
                         <h2 className="text-xl font-bold text-white">Auto-Pilot Setup</h2>
                    </div>
                    <button onClick={onClose} className="p-2 bg-zinc-800 rounded-full"><X className="text-zinc-500 hover:text-white" size={20}/></button>
                </div>

                {step === 1 ? (
                    <div className="p-6 space-y-4">
                        <p className="text-zinc-400 text-sm">Gemini AI will analyze your strain and setup to create a custom 1-week care package.</p>
                        
                        <div>
                            <label className="text-xs text-zinc-500 uppercase font-bold ml-1">Strain Name</label>
                            <input 
                                value={config.strain}
                                onChange={e => setConfig({...config, strain: e.target.value})}
                                placeholder="e.g. Gorilla Glue #4"
                                className="w-full mt-1 bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white placeholder-zinc-600 focus:border-amber-500/50 outline-none"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                             <div>
                                <label className="text-xs text-zinc-500 uppercase font-bold ml-1">Stage</label>
                                <select 
                                    value={config.stage}
                                    onChange={e => setConfig({...config, stage: e.target.value})}
                                    className="w-full mt-1 bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white outline-none appearance-none"
                                >
                                    <option>Seedling</option>
                                    <option>Vegetative</option>
                                    <option>Flowering</option>
                                    <option>Flushing</option>
                                </select>
                             </div>
                             <div>
                                <label className="text-xs text-zinc-500 uppercase font-bold ml-1">Medium</label>
                                <select 
                                    value={config.medium}
                                    onChange={e => setConfig({...config, medium: e.target.value})}
                                    className="w-full mt-1 bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white outline-none appearance-none"
                                >
                                    <option>Soil</option>
                                    <option>Coco Coir</option>
                                    <option>Hydroponic</option>
                                </select>
                             </div>
                        </div>
                        
                        {error && <div className="text-red-400 text-sm p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center"><AlertCircle size={16} className="mr-2"/>{error}</div>}

                        <div className="pt-4">
                            <Button 
                                variant="ai" 
                                className="w-full" 
                                onClick={handleGenerate}
                                isLoading={loading}
                                icon={Sparkles}
                                disabled={!config.strain || !isPremium}
                            >
                                {loading ? "Analyzing..." : (isPremium ? "Generate Schedule" : "Requires Pro")}
                            </Button>
                             {!isPremium && <p className="text-center text-xs text-zinc-500 mt-2">Requires Canopy Pro subscription.</p>}
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col max-h-[60vh]">
                        <div className="flex-1 overflow-y-auto p-4 space-y-2">
                            <p className="text-zinc-400 text-sm mb-4">Review the generated tasks below. They will be added to your schedule when applied.</p>
                            {generatedPlan && generatedPlan.map((task, i) => {
                                const Icon = taskIcons[task.type] || Check;
                                const colorClass = taskColors[task.type] || 'text-zinc-400 bg-zinc-800';
                                return (
                                    <div key={i} className="flex items-center p-3 bg-zinc-800/50 rounded-xl border border-white/5">
                                        <div className={`w-10 h-10 rounded-full flex items-center justify-center mr-3 ${colorClass}`}>
                                            <Icon size={18} />
                                        </div>
                                        <div>
                                            <div className="text-white font-medium text-sm">{task.title}</div>
                                            <div className="text-xs text-zinc-500 capitalize">{task.day} • {task.type}</div>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                        <div className="p-4 border-t border-zinc-800 bg-zinc-900 flex space-x-3">
                            <Button onClick={() => setStep(1)} variant="secondary" className="flex-1">
                                Back
                            </Button>
                            <Button onClick={() => {
                                onApply(generatedPlan);
                                setToast({ message: `${generatedPlan.length} tasks added to your schedule!`, type: 'success' });
                            }} className="flex-1" variant="primary">
                                Apply {generatedPlan.length} Tasks
                            </Button>
                        </div>
                    </div>
                )}
             </div>
        </div>
    );
};


// --- SCREENS ---

// 1. DASHBOARD / GARDEN
const Dashboard = ({ user, isPremium, setPremiumModal, db, isAuthReady, setToast }) => {
  const [plants, setPlants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAddPlant, setShowAddPlant] = useState(false);
  
  // New Plant Form State
  const [newPlantName, setNewPlantName] = useState('');
  const [newPlantStrain, setNewPlantStrain] = useState('');
  const [newPlantStage, setNewPlantStage] = useState('Seedling');

  // Firestore Listener for Plants
  useEffect(() => {
    if (!db || !user || !isAuthReady) return;

    const path = getCollectionPath(user.uid, 'plants');
    const plantsCollection = collection(db, path);

    // Real-time listener
    const unsubscribe = onSnapshot(plantsCollection, (snapshot) => {
      const plantData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })).reverse(); // Reverse to show latest first
      setPlants(plantData);
      setLoading(false);
    }, (error) => {
        console.error("Error fetching plants:", error);
        setToast({ message: "Failed to load plants.", type: 'error' });
        setLoading(false);
    });

    return () => unsubscribe();
  }, [db, user, isAuthReady, setToast]);

  const handleAddPlant = async (e) => {
    e.preventDefault();
    if (!db || !user) return;
    if (!newPlantName || !newPlantStrain) {
        setToast({ message: "Please provide a name and strain.", type: 'error' });
        return;
    }

    if (!isPremium && plants.length >= 2) {
      setShowAddPlant(false);
      setPremiumModal(true);
      return;
    }
    
    try {
        const path = getCollectionPath(user.uid, 'plants');
        await addDoc(collection(db, path), {
            name: newPlantName,
            strain: newPlantStrain,
            stage: newPlantStage,
            health: 100, 
            plantedDate: new Date().toISOString(),
            nextWater: new Date(Date.now() + 86400000 * 2).toISOString(), // Mock 2 days from now
            createdAt: new Date().toISOString()
        });
        setToast({ message: `${newPlantName} added to the garden!`, type: 'success' });
        setShowAddPlant(false);
        setNewPlantName('');
        setNewPlantStrain('');
        setNewPlantStage('Seedling');
    } catch (e) {
        console.error("Failed to add plant:", e);
        setToast({ message: "Error adding plant. Check permissions.", type: 'error' });
    }
  };

  const deletePlant = async (plantId, plantName) => {
    if(!window.confirm(`Are you sure you want to archive ${plantName}? This cannot be undone.`)) return;
    try {
        const path = getCollectionPath(user.uid, 'plants');
        await deleteDoc(doc(db, path, plantId));
        setToast({ message: `${plantName} archived successfully.`, type: 'info' });
    } catch (e) {
        console.error("Failed to delete plant:", e);
        setToast({ message: "Error deleting plant. Check permissions.", type: 'error' });
    }
  };

  return (
    <div className="pb-24 pt-14 px-5">
      <header className="flex justify-between items-end mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">My Canopy</h1>
          <p className="text-zinc-400 text-sm mt-1">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <button 
          onClick={() => setShowAddPlant(true)}
          className="bg-emerald-500/10 text-emerald-400 p-3 rounded-full hover:bg-emerald-500/20 transition-colors"
        >
          <Plus size={24} />
        </button>
      </header>

      {/* Summary Stats (Mock Data) */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        <Card className="flex flex-col justify-between h-32 relative overflow-hidden group">
          {!isPremium && <PremiumLock isPremium={isPremium} onUnlock={() => setPremiumModal(true)} />}
          <div className="z-0">
            <div className="bg-emerald-500/10 w-8 h-8 rounded-full flex items-center justify-center mb-2">
              <Thermometer size={16} className="text-emerald-400" />
            </div>
            <span className="text-zinc-400 text-xs uppercase tracking-wider font-semibold">Avg Temp</span>
          </div>
          <div className="z-0">
            <span className="text-2xl font-bold text-white">76°F</span>
            <span className="text-emerald-500 text-xs ml-2">Perfect</span>
          </div>
        </Card>
        
        <Card className="flex flex-col justify-between h-32 relative overflow-hidden">
           {!isPremium && <PremiumLock isPremium={isPremium} onUnlock={() => setPremiumModal(true)} />}
           <div className="z-0">
            <div className="bg-blue-500/10 w-8 h-8 rounded-full flex items-center justify-center mb-2">
              <Droplets size={16} className="text-blue-400" />
            </div>
            <span className="text-zinc-400 text-xs uppercase tracking-wider font-semibold">Humidity</span>
          </div>
          <div className="z-0">
            <span className="text-2xl font-bold text-white">55%</span>
            <span className="text-zinc-500 text-xs ml-2">Low side</span>
          </div>
        </Card>
      </div>

      {/* Active Plants List */}
      <h2 className="text-white text-lg font-semibold mb-3">Active Grows ({plants.length} / {isPremium ? '∞' : '2'})</h2>
      {loading ? (
        <div className="text-center py-10 text-zinc-500 flex items-center justify-center"><Loader size={20} className="animate-spin mr-2"/> Loading your garden...</div>
      ) : plants.length === 0 ? (
        <div className="text-center py-12 bg-zinc-900/40 rounded-3xl border border-dashed border-zinc-800">
          <Sprout size={48} className="mx-auto text-zinc-700 mb-3" />
          <p className="text-zinc-400">No plants yet.</p>
          <button onClick={() => setShowAddPlant(true)} className="text-emerald-400 font-medium mt-2 text-sm">Start your first grow</button>
        </div>
      ) : (
        <div className="space-y-3">
          {plants.map(plant => (
            <Card key={plant.id} className="relative overflow-hidden">
              <div className="flex justify-between items-start">
                <div className="flex items-start space-x-4">
                  <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-900 to-zinc-900 flex items-center justify-center border border-white/5">
                    <Leaf size={20} className="text-emerald-500" />
                  </div>
                  <div>
                    <h3 className="text-white font-semibold text-lg leading-tight">{plant.name}</h3>
                    <p className="text-zinc-500 text-sm">{plant.strain} • {plant.stage}</p>
                  </div>
                </div>
                <button onClick={() => deletePlant(plant.id, plant.name)} className="text-zinc-600 hover:text-red-400">
                  <X size={16} />
                </button>
              </div>
              
              <div className="mt-4 flex items-center justify-between">
                <div className="flex space-x-2">
                  <span className="px-2 py-1 rounded-md bg-zinc-800 text-zinc-300 text-xs flex items-center">
                    <Droplets size={10} className="mr-1 text-blue-400" /> Next Water: {Math.ceil((new Date(plant.nextWater).getTime() - Date.now()) / 86400000)} days
                  </span>
                  <span className="px-2 py-1 rounded-md bg-zinc-800 text-zinc-300 text-xs flex items-center">
                    <TrendingUp size={10} className="mr-1 text-red-400" /> Health: {plant.health}%
                  </span>
                </div>
                <ChevronRight size={18} className="text-zinc-600" />
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add Plant Modal */}
      {showAddPlant && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-zinc-900 border border-zinc-800 w-full max-w-md rounded-3xl p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-300">
            <form onSubmit={handleAddPlant}>
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-xl font-bold text-white">New Plant</h2>
                <button type="button" onClick={() => setShowAddPlant(false)} className="bg-zinc-800 p-2 rounded-full text-zinc-400 hover:text-white"><X size={20}/></button>
              </div>
              
              <div className="space-y-4">
                <div>
                  <label className="text-xs text-zinc-500 uppercase font-bold ml-1 block mb-1">Nickname</label>
                  <input 
                    value={newPlantName}
                    onChange={(e) => setNewPlantName(e.target.value)}
                    placeholder="e.g., 'Big Bertha'"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white focus:border-emerald-500/50 outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-500 uppercase font-bold ml-1 block mb-1">Strain</label>
                  <input 
                    value={newPlantStrain}
                    onChange={(e) => setNewPlantStrain(e.target.value)}
                    placeholder="e.g., 'Blue Dream'"
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white focus:border-emerald-500/50 outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-500 uppercase font-bold ml-1 block mb-1">Current Stage</label>
                   <select 
                        value={newPlantStage}
                        onChange={e => setNewPlantStage(e.target.value)}
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl p-3 text-white outline-none appearance-none"
                    >
                        <option>Seedling</option>
                        <option>Vegetative</option>
                        <option>Flowering</option>
                        <option>Flushing</option>
                    </select>
                </div>
              </div>

              <div className="mt-6">
                <Button type="submit" className="w-full" icon={Plus} disabled={!newPlantName || !newPlantStrain}>
                  Add Plant
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

// 2. SCHEDULE / TASKS
const Schedule = ({ user, isPremium, setPremiumModal, db, isAuthReady, setToast }) => {
    const [tasks, setTasks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showAutoPilot, setShowAutoPilot] = useState(false);
    const [filter, setFilter] = useState('upcoming'); // 'upcoming', 'completed'

    // Firestore Listener for Tasks
    useEffect(() => {
        if (!db || !user || !isAuthReady) return;

        const path = getCollectionPath(user.uid, 'tasks');
        const tasksCollection = collection(db, path);

        const unsubscribe = onSnapshot(tasksCollection, (snapshot) => {
            const taskData = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
            setTasks(taskData);
            setLoading(false);
        }, (error) => {
            console.error("Error fetching tasks:", error);
            setToast({ message: "Failed to load tasks.", type: 'error' });
            setLoading(false);
        });

        return () => unsubscribe();
    }, [db, user, isAuthReady, setToast]);

    const handleApplyAutoPilot = async (newTasks) => {
        if (!db || !user) return;
        setShowAutoPilot(false);

        try {
            const path = getCollectionPath(user.uid, 'tasks');
            
            const baseDate = new Date();
            for (let i = 0; i < newTasks.length; i++) {
                const task = newTasks[i];
                const taskDate = new Date(baseDate.getTime() + (i * 86400000));
                
                await addDoc(collection(db, path), {
                    title: task.title,
                    type: task.type,
                    dueDate: taskDate.toISOString(),
                    completed: false,
                    createdAt: new Date().toISOString()
                });
            }
        } catch (e) {
            console.error("Failed to add AI tasks:", e);
            setToast({ message: "Error applying Auto-Pilot tasks.", type: 'error' });
        }
    };

    const toggleTaskCompleted = async (taskId, currentStatus) => {
        if (!db || !user) return;
        try {
            const path = getCollectionPath(user.uid, 'tasks');
            const taskRef = doc(db, path, taskId);
            await updateDoc(taskRef, {
                completed: !currentStatus,
                completedAt: !currentStatus ? new Date().toISOString() : null
            });
             setToast({ message: currentStatus ? "Task marked as incomplete." : "Task completed! 🌱", type: 'success' });
        } catch (e) {
            console.error("Failed to update task:", e);
            setToast({ message: "Error updating task status.", type: 'error' });
        }
    };

    const taskIcons = {
        water: Droplets,
        feed: DollarSign,
        check: Search,
        prune: Leaf,
        environment: Thermometer,
        default: Check,
    };

    const taskColors = {
        water: 'bg-blue-500/10 text-blue-400',
        feed: 'bg-amber-500/10 text-amber-400',
        check: 'bg-purple-500/10 text-purple-400',
        prune: 'bg-red-500/10 text-red-400',
        environment: 'bg-cyan-500/10 text-cyan-400',
        default: 'bg-zinc-800 text-zinc-400',
    };

    const filteredTasks = useMemo(() => {
        const sortedTasks = tasks.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());
        
        if (filter === 'upcoming') {
            return sortedTasks.filter(task => !task.completed);
        } else {
            return sortedTasks.filter(task => task.completed).sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime()); // Sort completed by most recent
        }
    }, [tasks, filter]);

    return (
        <div className="pb-24 pt-14 px-5">
            <header className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-3xl font-bold text-white tracking-tight">Care Schedule</h1>
                    <p className="text-zinc-400 text-sm mt-1">Your next steps for a successful grow.</p>
                </div>
                <Button 
                    variant="ai" 
                    icon={Sparkles} 
                    className="h-10 text-sm px-3"
                    onClick={() => setShowAutoPilot(true)}
                >
                    Auto-Pilot
                </Button>
            </header>

            {/* Filter */}
            <div className="flex justify-start mb-6 border border-zinc-800 rounded-xl bg-zinc-900/50 p-1">
                <button 
                    onClick={() => setFilter('upcoming')}
                    className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${
                        filter === 'upcoming' ? 'bg-emerald-500 text-white shadow-md' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                    Upcoming
                </button>
                <button 
                    onClick={() => setFilter('completed')}
                    className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${
                        filter === 'completed' ? 'bg-emerald-500 text-white shadow-md' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                    Completed
                </button>
            </div>
            
            {loading ? (
                <div className="text-center py-10 text-zinc-500 flex items-center justify-center"><Loader size={20} className="animate-spin mr-2"/> Loading tasks...</div>
            ) : filteredTasks.length === 0 ? (
                 <div className="text-center py-12 bg-zinc-900/40 rounded-3xl border border-dashed border-zinc-800">
                    <Calendar size={48} className="mx-auto text-zinc-700 mb-3" />
                    <p className="text-zinc-400">
                        {filter === 'upcoming' ? "You're all caught up! Tap Auto-Pilot to generate new tasks." : "No tasks completed yet."}
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {filteredTasks.map(task => {
                        const Icon = taskIcons[task.type] || taskIcons.default;
                        const colorClass = taskColors[task.type] || taskColors.default;
                        const dueDate = new Date(task.dueDate);
                        
                        return (
                            <Card key={task.id} className={`p-4 flex items-center justify-between ${task.completed ? 'opacity-50' : ''}`}>
                                <div className="flex items-center space-x-4">
                                    <button 
                                        onClick={() => toggleTaskCompleted(task.id, task.completed)}
                                        className={`w-8 h-8 rounded-full flex items-center justify-center border-2 transition-all ${
                                            task.completed ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-zinc-700 text-zinc-700 hover:border-emerald-500'
                                        }`}
                                    >
                                        {task.completed ? <Check size={16} /> : <div className="w-3 h-3 rounded-full bg-zinc-800"></div>}
                                    </button>
                                    <div>
                                        <div className={`text-white font-medium ${task.completed ? 'line-through text-zinc-500' : ''}`}>{task.title}</div>
                                        <div className="text-xs text-zinc-500 flex items-center">
                                            <Icon size={12} className={`mr-1 ${task.completed ? 'text-zinc-500' : colorClass}`} />
                                            <span className="capitalize mr-2">{task.type}</span> 
                                            &bull; {dueDate.toLocaleDateString()}
                                        </div>
                                    </div>
                                </div>
                                {!task.completed && (
                                     <span className={`text-xs font-semibold px-2 py-1 rounded-full ${colorClass}`}>
                                        {dueDate.getTime() < Date.now() ? 'Overdue' : 'Due Soon'}
                                     </span>
                                )}
                            </Card>
                        )
                    })}
                </div>
            )}

            {showAutoPilot && (
                <AutoPilotModal 
                    onClose={() => setShowAutoPilot(false)}
                    onApply={handleApplyAutoPilot}
                    isPremium={isPremium}
                    setToast={setToast}
                />
            )}
        </div>
    );
};

// 3. RESEARCH / WIKI
const Research = () => {
    // Mock data for a comprehensive knowledge base
    const categories = [
        { name: 'Nutrient Deficiencies', icon: AlertCircle, color: 'text-red-400', articles: [
            { title: 'Magnesium Deficiency', summary: 'Yellowing edges on older leaves, often mistaken for other issues.' },
            { title: 'Nitrogen Imbalance', summary: 'Overall yellowing (deficiency) or dark green, clawed leaves (excess).' },
        ]},
        { name: 'Pest & Disease Control', icon: Leaf, color: 'text-green-400', articles: [
            { title: 'Spider Mites Guide', summary: 'Identifying webbing and treatment using neem oil and predatory insects.' },
            { title: 'Powdery Mildew', summary: 'White, powdery spots and prevention methods using high airflow.' },
        ]},
        { name: 'Grow Stages', icon: TrendingUp, color: 'text-purple-400', articles: [
            { title: 'Seedling Phase', summary: 'Focus on low light, high humidity, and gentle watering.' },
            { title: 'Flowering & Budding', summary: 'Switching light cycles and optimizing Phosphorus/Potassium ratios.' },
        ]},
        { name: 'Equipment & Setup', icon: Sun, color: 'text-amber-400', articles: [
            { title: 'LED Light Spectrum', summary: 'Understanding Photosynthetic Photon Flux Density (PPFD) and DLI.' },
            { title: 'Hydroponic Systems', summary: 'Comparing DWC, RDWC, and drip-feed setups.' },
        ]},
    ];

    const [searchTerm, setSearchTerm] = useState('');

    const filteredCategories = useMemo(() => {
        if (!searchTerm) return categories;
        const lowerCaseSearch = searchTerm.toLowerCase();
        
        return categories.map(category => ({
            ...category,
            articles: category.articles.filter(article => 
                article.title.toLowerCase().includes(lowerCaseSearch) || 
                article.summary.toLowerCase().includes(lowerCaseSearch)
            )
        })).filter(category => category.articles.length > 0);
    }, [searchTerm]);

    return (
        <div className="pb-24 pt-14 px-5">
            <header className="mb-6">
                <h1 className="text-3xl font-bold text-white tracking-tight">Grow Wiki</h1>
                <p className="text-zinc-400 text-sm mt-1">Search the world's most complete cannabis knowledge base.</p>
            </header>

            {/* Search Bar */}
            <div className="relative mb-6">
                <Search size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input
                    type="text"
                    placeholder="Search for 'Calcium deficiency', 'pH lock-out', etc."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl py-3 pl-12 pr-4 text-white placeholder-zinc-500 focus:border-emerald-500/50 outline-none"
                />
            </div>

            {/* Categories/Results */}
            <div className="space-y-6">
                {filteredCategories.length > 0 ? filteredCategories.map(category => (
                    <div key={category.name}>
                        <h2 className="text-xl font-semibold text-white mb-3 flex items-center">
                            <category.icon size={20} className={`mr-2 ${category.color}`} />
                            {category.name}
                        </h2>
                        <div className="space-y-3">
                            {category.articles.map((article, index) => (
                                <Card key={index} onClick={() => console.log(`Viewing article: ${article.title}`)}>
                                    <h3 className="text-white font-medium">{article.title}</h3>
                                    <p className="text-zinc-400 text-sm mt-1">{article.summary}</p>
                                </Card>
                            ))}
                        </div>
                    </div>
                )) : (
                     <div className="text-center py-12 bg-zinc-900/40 rounded-3xl border border-dashed border-zinc-800">
                        <Search size={48} className="mx-auto text-zinc-700 mb-3" />
                        <p className="text-zinc-400">No results found for "{searchTerm}".</p>
                    </div>
                )}
            </div>
        </div>
    );
};

// 4. SETTINGS / MORE
const Settings = ({ user, isPremium, setPremiumModal }) => {
  return (
    <div className="pb-24 pt-14 px-5">
        <header className="mb-6">
            <h1 className="text-3xl font-bold text-white tracking-tight">Settings & Account</h1>
            <p className="text-zinc-400 text-sm mt-1">Manage your preferences and subscription.</p>
        </header>

        {/* Account Info */}
        <Card className="mb-6">
            <div className="flex items-center space-x-4">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 flex items-center justify-center">
                    <Leaf size={24} className="text-emerald-400" />
                </div>
                <div>
                    <h3 className="text-white font-semibold">User ID</h3>
                    <p className="text-zinc-400 text-xs truncate max-w-[200px] sm:max-w-full">{user?.uid || 'Not Authenticated'}</p>
                </div>
            </div>
        </Card>

        {/* Premium Section */}
        <div className="mb-8">
            <h2 className="text-lg font-semibold text-white mb-3">Subscription</h2>
            <Card>
                <div className="flex justify-between items-center">
                    <div className="flex items-center space-x-3">
                        <Star size={24} className={isPremium ? 'text-amber-400 fill-amber-400/20' : 'text-zinc-600'} />
                        <div>
                            <h3 className="text-white font-medium">Canopy Pro</h3>
                            <p className={`text-sm ${isPremium ? 'text-green-400' : 'text-zinc-500'}`}>
                                {isPremium ? 'Active' : 'Free Tier'}
                            </p>
                        </div>
                    </div>
                    {isPremium ? (
                         <Button variant="ghost" className="text-sm px-3 py-1">Manage</Button>
                    ) : (
                        <Button variant="premium" onClick={() => setPremiumModal(true)} icon={Lock} className="text-sm px-3 py-1">
                            Upgrade
                        </Button>
                    )}
                </div>
            </Card>
        </div>

        {/* General Settings */}
        <div>
            <h2 className="text-lg font-semibold text-white mb-3">General</h2>
            <div className="space-y-3">
                <button 
                    onClick={() => console.log('Navigate to Notifications')}
                    className="w-full text-left bg-zinc-900/60 backdrop-blur-xl border border-white/5 rounded-3xl p-5 flex justify-between items-center cursor-pointer hover:bg-zinc-800/60 transition-colors"
                >
                    <span className="text-zinc-300 flex items-center"><Smartphone size={18} className="mr-3 text-zinc-500"/>Notifications</span>
                    <ChevronRight size={18} className="text-zinc-600" />
                </button>
                <button 
                    onClick={() => console.log('Toggle Units')}
                    className="w-full text-left bg-zinc-900/60 backdrop-blur-xl border border-white/5 rounded-3xl p-5 flex justify-between items-center cursor-pointer hover:bg-zinc-800/60 transition-colors"
                >
                    <span className="text-zinc-300 flex items-center"><Wind size={18} className="mr-3 text-zinc-500"/>Metric Units (F/C)</span>
                    <span className="text-emerald-400 font-medium text-sm">Fahrenheit</span>
                </button>
                <button 
                    onClick={() => console.log('Open Feedback')}
                    className="w-full text-left bg-zinc-900/60 backdrop-blur-xl border border-white/5 rounded-3xl p-5 flex justify-between items-center cursor-pointer hover:bg-zinc-800/60 transition-colors"
                >
                    <span className="text-zinc-300 flex items-center"><MessageCircle size={18} className="mr-3 text-zinc-500"/>Feedback</span>
                    <ChevronRight size={18} className="text-zinc-600" />
                </button>
            </div>
        </div>
    </div>
  );
};


// --- MAIN APP COMPONENT ---
const App = () => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [user, setUser] = useState(null);
  const [showPremiumModal, setShowPremiumModal] = useState(false);
  const [showAIChat, setShowAIChat] = useState(false);
  const [isPremium, setIsPremium] = useState(false); // Mock premium status
  const [toast, setToast] = useState(null);

  // 1. FIREBASE INITIALIZATION AND AUTHENTICATION
  useEffect(() => {
    if (isAppInit || Object.keys(firebaseConfig).length === 0) {
      if (Object.keys(firebaseConfig).length === 0) {
          console.error("Firebase config is empty. Cannot initialize services.");
      }
      return;
    }

    try {
      app = initializeApp(firebaseConfig);
      db = getFirestore(app);
      auth = getAuth(app);
      isAppInit = true;

      const handleAuth = async () => {
        try {
          if (initialAuthToken) {
            await signInWithCustomToken(auth, initialAuthToken);
          } else {
            await signInAnonymously(auth);
          }
        } catch (e) {
          console.error("Firebase Sign-in Failed:", e);
        }
      };

      const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
        setUser(currentUser);
        setIsAuthReady(true);
      });

      handleAuth();

      return () => unsubscribe();
    } catch (e) {
      console.error("Firebase Initialization Error:", e);
      setIsAuthReady(true); 
    }
  }, []);

  const handleUnlockPremium = () => {
      setShowPremiumModal(false);
      setIsPremium(true); // Mock successful payment
      setToast({ message: "Canopy Pro Activated! Enjoy the full experience.", type: 'premium' });
  }

  const renderContent = () => {
    if (!isAuthReady) {
        return (
             <div className="flex flex-col items-center justify-center h-full text-zinc-400 pt-32">
                 <Loader size={32} className="animate-spin mb-4 text-emerald-500" />
                 <p>Connecting to Canopy Network...</p>
             </div>
        );
    }
    
    // Pass down necessary props
    const contentProps = { user, isPremium, setPremiumModal: setShowPremiumModal, db, isAuthReady, setToast };

    switch (activeTab) {
      case 'dashboard':
        return <Dashboard {...contentProps} />;
      case 'schedule':
        return <Schedule {...contentProps} />;
      case 'research':
        return <Research />;
      case 'settings':
        return <Settings {...contentProps} />;
      default:
        return <Dashboard {...contentProps} />;
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white font-sans">
      <style>{`
        body { margin: 0; background-color: #09090b; }
        .drop-shadow-glow { filter: drop-shadow(0 0 4px rgba(52, 211, 153, 0.7)); }
        /* Safe Area Fallback */
        .pb-safe { padding-bottom: constant(safe-area-inset-bottom); padding-bottom: env(safe-area-inset-bottom); }
        .pt-safe { padding-top: constant(safe-area-inset-top); padding-top: env(safe-area-inset-top); }
        
        /* Custom Premium Toast Color */
        .bg-premium { background: linear-gradient(135deg, #fde047, #ca8a04); }
      `}</style>
      
      <div className="max-w-xl mx-auto min-h-screen bg-zinc-900 shadow-2xl shadow-black/50 relative">
        {renderContent()}
      </div>

      <TabBar activeTab={activeTab} onTabChange={setActiveTab} onAIChatOpen={() => setShowAIChat(true)}/>

      {/* Global Modals */}
      {showPremiumModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
              <div className="bg-zinc-900 border border-zinc-800 w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl animate-in slide-in-from-bottom-10 duration-300">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-amber-300 to-yellow-600 flex items-center justify-center mx-auto mb-4 shadow-xl shadow-amber-500/30">
                      <Star className="text-black" size={32} fill="currentColor" />
                  </div>
                  <h2 className="text-2xl font-bold text-white mb-2">Unlock Canopy Pro</h2>
                  <p className="text-zinc-400 mb-6">Go Pro for unlimited plants, advanced monitoring features, and the powerful Auto-Pilot AI tool.</p>
                  <Button variant="premium" className="w-full mb-3" onClick={handleUnlockPremium} icon={DollarSign}>
                      Upgrade Now ($4.99/mo)
                  </Button>
                  <Button variant="ghost" className="w-full text-zinc-500" onClick={() => setShowPremiumModal(false)}>
                      No, thanks
                  </Button>
              </div>
          </div>
      )}
      
      {showAIChat && <AIChatModal onClose={() => setShowAIChat(false)} />}
      
      {/* Toast Notification Area */}
      {toast && (
          <Toast 
            message={toast.message} 
            type={toast.type} 
            onClose={() => setToast(null)} 
          />
      )}
    </div>
  );
};

export default App;