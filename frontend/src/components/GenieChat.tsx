'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Sparkles,
  Wrench,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { streamChat, type CartData, type ChatStreamEvent, type UserProfile } from '@/lib/api';

interface ToolTrace {
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
}

export interface UIMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_event';
  content: string;
  toolTraces?: ToolTrace[];
  metrics?: ChatStreamEvent['metrics'];
}

interface GenieChatProps {
  user: UserProfile;
  onCartUpdated: (cart: CartData) => void;
  onOrderPlacedOrUpdated: () => void;
  externalNotification?: string | null;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'Show me top-rated South Indian restaurants in my city',
  'What is in my cart right now?',
  'Track my latest order',
];

export function GenieChat({
  user,
  onCartUpdated,
  onOrderPlacedOrUpdated,
  externalNotification,
}: GenieChatProps) {
  const storageKey = `twiggy_chat_${user.id}`;
  const welcomeMessage: UIMessage = {
    id: 'welcome',
    role: 'assistant',
    content: `Hi ${user.name}! I'm Twiggy Genie. I'll strictly respect your ${user.diet.toUpperCase()} diet${
      user.allergens.length > 0 ? ` and block ${user.allergens.join(', ')}` : ''
    }. Type or tap the mic to tell me what you're craving!`,
  };

  const [messages, setMessages] = useState<UIMessage[]>(() => {
    if (typeof window === 'undefined') return [welcomeMessage];
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as UIMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore malformed storage
    }
    return [welcomeMessage];
  });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  // Voice recognition state
  const [speechSupported, setSpeechSupported] = useState(false);
  const [voiceState, setVoiceState] = useState<'idle' | 'listening' | 'processing'>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages));
    } catch {
      // ignore quota errors
    }
  }, [messages, storageKey]);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!externalNotification) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `ev-${Date.now()}`,
        role: 'system_event',
        content: externalNotification,
      },
    ]);
  }, [externalNotification]);

  const speakText = (text: string) => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ''));
    utterance.lang = 'en-IN';
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  };

  const sendMessage = async (textToSend?: string) => {
    const text = (textToSend ?? input).trim();
    if (!text || sending) return;

    const userMsg: UIMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
    };

    const assistantId = `a-${Date.now() + 1}`;
    const assistantMsg: UIMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      toolTraces: [],
    };

    const history = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    if (!textToSend) setInput('');
    setSending(true);

    let fullAssistantText = '';

    try {
      await streamChat(text, history, (ev) => {
        if (ev.type === 'tool_call' && ev.name) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    toolTraces: [
                      ...(m.toolTraces ?? []),
                      { name: ev.name!, args: ev.args ?? {} },
                    ],
                  }
                : m
            )
          );
        } else if (ev.type === 'tool_result' && ev.name) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const traces = [...(m.toolTraces ?? [])];
              const idx = traces.findLastIndex((t) => t.name === ev.name && t.result === undefined);
              if (idx !== -1) {
                traces[idx] = { ...traces[idx], result: ev.result, isError: ev.isError };
              }
              return { ...m, toolTraces: traces };
            })
          );
          if (ev.name === 'place_order' || ev.name === 'cancel_order') {
            onOrderPlacedOrUpdated();
          }
        } else if (ev.type === 'delta' && ev.text) {
          fullAssistantText += ev.text;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + ev.text } : m
            )
          );
        } else if (ev.type === 'cart' && ev.cart) {
          onCartUpdated(ev.cart);
        } else if (ev.type === 'done' && ev.metrics) {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, metrics: ev.metrics } : m))
          );
          if (fullAssistantText) speakText(fullAssistantText);
        } else if (ev.type === 'error') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: `Error: ${ev.text || 'Failed to get response'}` }
                : m
            )
          );
        }
      });
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: `Error: ${err instanceof Error ? err.message : 'Connection failed'}`,
              }
            : m
        )
      );
    } finally {
      setSending(false);
      setVoiceState('idle');
    }
  };

  const toggleVoiceRecording = () => {
    setVoiceError(null);

    if (voiceState === 'listening') {
      recognitionRef.current?.stop();
      setVoiceState('idle');
      return;
    }

    if (!speechSupported) {
      setVoiceError('Voice input is not supported in this browser. Please type your request.');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError('Speech recognition unavailable.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setVoiceState('listening');
        setVoiceError(null);
      };

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setVoiceState('processing');
          setInput(transcript);
          void sendMessage(transcript);
        } else {
          setVoiceState('idle');
          setVoiceError('Could not hear anything. Please try again.');
        }
      };

      recognition.onerror = (event) => {
        setVoiceState('idle');
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Microphone access denied. Please allow mic permissions in your browser.');
        } else if (event.error === 'no-speech') {
          setVoiceError('No speech detected. Tap the mic and speak clearly.');
        } else {
          setVoiceError(`Voice error: ${event.error}`);
        }
      };

      recognition.onend = () => {
        setVoiceState((prev) => (prev === 'listening' ? 'idle' : prev));
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setVoiceState('idle');
      setVoiceError('Could not start voice recognition.');
    }
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 bg-gradient-to-r from-orange-50/80 to-amber-50/60 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shadow-sm">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Genie AI Assistant</h2>
            <p className="text-xs text-slate-600">
              Ask by text or voice • Safe {user.diet.toUpperCase()} recommendations
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            aria-label={speakReplies ? 'Mute voice replies' : 'Speak AI replies'}
            title={speakReplies ? 'Voice replies ON' : 'Voice replies OFF'}
            className={`p-2 rounded-xl border text-xs transition ${
              speakReplies
                ? 'bg-orange-50 border-orange-300 text-orange-700'
                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
          >
            {speakReplies ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <span className="hidden sm:inline-flex px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
            Guardrails Active
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {messages.map((msg) => {
          if (msg.role === 'system_event') {
            return (
              <div
                key={msg.id}
                className="mx-auto max-w-md px-3.5 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs text-center font-medium"
              >
                {msg.content}
              </div>
            );
          }

          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm ${
                  isUser
                    ? 'bg-orange-500 text-white rounded-br-sm shadow-sm'
                    : 'bg-slate-100 text-slate-900 rounded-bl-sm'
                }`}
              >
                {msg.toolTraces && msg.toolTraces.length > 0 && (
                  <div className="mb-2.5 space-y-1.5">
                    {msg.toolTraces.map((trace, i) => {
                      const key = `${msg.id}-${i}`;
                      const expanded = expandedTools[key];
                      return (
                        <div
                          key={key}
                          className="rounded-xl bg-white border border-slate-200 text-xs overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTools((p) => ({ ...p, [key]: !p[key] }))
                            }
                            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-slate-50 text-left"
                          >
                            <span className="flex items-center gap-1.5 font-mono font-semibold text-slate-700">
                              <Wrench className="w-3.5 h-3.5 text-orange-500" />
                              {trace.name}
                            </span>
                            <span className="flex items-center gap-1.5">
                              {trace.result === undefined ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
                              ) : trace.isError ? (
                                <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              )}
                              {expanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                              )}
                            </span>
                          </button>
                          {expanded && (
                            <div className="px-3 py-2 border-t border-slate-100 bg-slate-50 font-mono text-[11px] space-y-1.5 overflow-x-auto">
                              <div>
                                <span className="text-slate-500">args: </span>
                                <span className="text-slate-800">
                                  {JSON.stringify(trace.args)}
                                </span>
                              </div>
                              {trace.result !== undefined && (
                                <div>
                                  <span className="text-slate-500">result: </span>
                                  <pre className="whitespace-pre-wrap text-slate-800 mt-0.5 max-h-40 overflow-y-auto">
                                    {JSON.stringify(trace.result, null, 2)}
                                  </pre>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {msg.content ? (
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                ) : (
                  sending && (
                    <div className="flex items-center gap-2 text-slate-600 text-xs">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
                      Finding the best safe options for you...
                    </div>
                  )
                )}

                {msg.metrics && (
                  <div className="mt-2 pt-1.5 border-t border-slate-200/70 text-[11px] text-slate-500 flex gap-3">
                    <span>{msg.metrics.toolCalls} tool calls</span>
                    <span>{(msg.metrics.latencyMs / 1000).toFixed(1)}s</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Voice status / error banner */}
      {(voiceState !== 'idle' || voiceError) && (
        <div
          className={`px-4 py-2 text-xs font-medium flex items-center justify-between border-t ${
            voiceError
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-orange-50 border-orange-200 text-orange-800'
          }`}
        >
          <span className="flex items-center gap-2">
            {voiceState === 'listening' && (
              <>
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                Listening... Speak your order now
              </>
            )}
            {voiceState === 'processing' && (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Processing your voice command...
              </>
            )}
            {voiceError && (
              <>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {voiceError}
              </>
            )}
          </span>
          {voiceState === 'listening' && (
            <button
              type="button"
              onClick={toggleVoiceRecording}
              className="px-2.5 py-0.5 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
            >
              Stop
            </button>
          )}
        </div>
      )}

      <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/70 flex gap-1.5 overflow-x-auto">
        {QUICK_PROMPTS.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={sending}
            onClick={() => void sendMessage(qp)}
            className="shrink-0 px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-orange-300 hover:text-orange-600 text-xs font-medium text-slate-700 transition"
          >
            {qp}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Genie to find food, edit cart, or track your order..."
          aria-label="Chat message input"
          disabled={sending}
          className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-400"
        />
        <button
          type="button"
          onClick={toggleVoiceRecording}
          disabled={sending}
          aria-label={voiceState === 'listening' ? 'Stop voice recording' : 'Start voice command'}
          title={
            speechSupported
              ? voiceState === 'listening'
                ? 'Stop recording'
                : 'Speak your order'
              : 'Voice input not supported in this browser'
          }
          className={`p-2.5 rounded-xl border transition disabled:opacity-50 ${
            voiceState === 'listening'
              ? 'bg-red-500 border-red-500 text-white animate-pulse'
              : speechSupported
                ? 'bg-slate-100 border-slate-200 hover:bg-orange-50 hover:border-orange-300 text-slate-700'
                : 'bg-slate-100 border-slate-200 text-slate-400'
          }`}
        >
          {voiceState === 'listening' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <button
          type="submit"
          disabled={sending || !input.trim()}
          aria-label="Send message"
          className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm flex items-center gap-1.5 transition disabled:opacity-50"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
