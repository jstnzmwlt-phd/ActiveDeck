import React, { useEffect, useRef, useState, useMemo } from 'react';
import { auth, db, storage } from '../firebase';
import { collection, query, orderBy, onSnapshot, addDoc, serverTimestamp, getDoc, getDocFromServer, doc, deleteDoc, updateDoc, arrayUnion, arrayRemove, increment, where, writeBatch, Timestamp, setDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { Message, Presentation, Poll, WordCloud, OpenEndedQuestion, GlobalSettings } from '../types';
import { useAuth } from './AuthProvider';
import { useBridge } from '../contexts/BridgeContext';
import { Send, HelpCircle, MessageSquare, MessageSquareOff, Trash2, ThumbsUp, Download, ToggleLeft, ToggleRight, BarChart2, CheckCircle2, XCircle, Cloud, Eye, EyeOff, Timer, Users, ChevronDown, ChevronUp, ChevronsLeft, ChevronsRight, Pin, Loader2, AlertCircle, Presentation as PresentationIcon, Paperclip, Maximize2, Minimize2, X, Square, Lock, Unlock, QrCode, Link2 } from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { QRCodeSVG } from 'qrcode.react';
import { motion } from 'motion/react';
import { MEDICAL_ICONS, MedicalIcon, generateIconGrid } from './MedicalIcon';
import { ImageLightboxModal } from './ImageLightboxModal';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const COMMON_TLDS = 'com|org|edu|gov|net|io|app|ai|dev|info|mil|int|ly|gle|xyz|site|online';
const EMAIL_PATTERN_STR = '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}';
const URL_PATTERN_STR = `(?:https?:\\/\\/(?:localhost(?::\\d+)?(?:\\/[^\\s]*)?|[^\\s.]+\\.[^\\s]+)|www\\.[^\\s.]+\\.[^\\s]+|(?<![a-zA-Z0-9@._%+-])(?:[a-zA-Z0-9-]+\\.)+(?:${COMMON_TLDS})(?:\\/[^\\s]*)?(?![a-zA-Z0-9-]|\\.[a-zA-Z0-9]))`;
const COMBINED_LINK_REGEX = new RegExp(`(${EMAIL_PATTERN_STR}|${URL_PATTERN_STR})`, 'gi');
const EXACT_EMAIL_REGEX = new RegExp(`^${EMAIL_PATTERN_STR}$`, 'i');
const EXACT_URL_REGEX = new RegExp(`^${URL_PATTERN_STR}$`, 'i');

const stripTrailingLinkPunctuation = (part: string): { cleanPart: string; trailingPunctuation: string } => {
  let cleanPart = part;
  let trailingPunctuation = '';
  while (cleanPart.length > 0) {
    const lastChar = cleanPart[cleanPart.length - 1];
    const isUnbalancedClosingParen =
      lastChar === ')' &&
      (cleanPart.match(/\)/g)?.length || 0) > (cleanPart.match(/\(/g)?.length || 0);
    const isUnbalancedClosingBracket =
      lastChar === ']' &&
      (cleanPart.match(/\]/g)?.length || 0) > (cleanPart.match(/\[/g)?.length || 0);
    const isTrailingPunct =
      /[.,;:!]/.test(lastChar) || isUnbalancedClosingParen || isUnbalancedClosingBracket;
    if (!isTrailingPunct) break;
    const candidate = cleanPart.slice(0, -1);
    if (EXACT_EMAIL_REGEX.test(candidate) || EXACT_URL_REGEX.test(candidate)) {
      cleanPart = candidate;
      trailingPunctuation = lastChar + trailingPunctuation;
    } else {
      break;
    }
  }
  return { cleanPart, trailingPunctuation };
};

const hasUrlInText = (text?: string): boolean => {
  if (!text) return false;
  const regex = new RegExp(COMBINED_LINK_REGEX.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const { cleanPart } = stripTrailingLinkPunctuation(match[0]);
    if (!EXACT_EMAIL_REGEX.test(cleanPart) && EXACT_URL_REGEX.test(cleanPart)) {
      return true;
    }
  }
  return false;
};

const renderTextWithLinks = (text: string, isDark: boolean = false) => {
  if (!text) return null;
  const linkClass = isDark
    ? "text-sky-300 hover:text-sky-200 underline break-all font-bold"
    : "text-blue-700 hover:text-blue-900 underline break-all font-bold";

  const parts = text.split(COMBINED_LINK_REGEX);
  return parts.map((part, index) => {
    if (!part) return null;

    const { cleanPart, trailingPunctuation } = stripTrailingLinkPunctuation(part);

    if (EXACT_EMAIL_REGEX.test(cleanPart)) {
      return (
        <React.Fragment key={index}>
          <a
            href={`mailto:${cleanPart}`}
            className={linkClass}
            onClick={(e) => e.stopPropagation()}
          >
            {cleanPart}
          </a>
          {trailingPunctuation}
        </React.Fragment>
      );
    }

    if (EXACT_URL_REGEX.test(cleanPart)) {
      const href = cleanPart.startsWith('http://') || cleanPart.startsWith('https://')
        ? cleanPart
        : `https://${cleanPart}`;
      return (
        <React.Fragment key={index}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={linkClass}
            onClick={(e) => e.stopPropagation()}
          >
            {cleanPart}
          </a>
          {trailingPunctuation}
        </React.Fragment>
      );
    }

    return part;
  });
};

const formatHtmlTextWithLinks = (text: string): string => {
  if (!text) return '';
  return text.replace(COMBINED_LINK_REGEX, (match) => {
    const { cleanPart, trailingPunctuation } = stripTrailingLinkPunctuation(match);

    if (EXACT_EMAIL_REGEX.test(cleanPart)) {
      return `<a href="mailto:${cleanPart}" style="color: #2563eb; text-decoration: underline; word-break: break-all;">${cleanPart}</a>${trailingPunctuation}`;
    }

    if (EXACT_URL_REGEX.test(cleanPart)) {
      const href = cleanPart.startsWith('http://') || cleanPart.startsWith('https://')
        ? cleanPart
        : `https://${cleanPart}`;
      return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline; word-break: break-all;">${cleanPart}</a>${trailingPunctuation}`;
    }

    return match;
  });
};

const INTERACTIVE_CHAT_BUFFER_MS = 20 * 1000; // 20-second buffer after interactive element ends to prevent late answer spillover into chat

const getExpiresMs = (exp: any): number => {
  if (!exp) return 0;
  if (typeof exp.toMillis === 'function') return exp.toMillis();
  if (typeof exp.toDate === 'function') return exp.toDate().getTime();
  if (exp.seconds !== undefined) return exp.seconds * 1000;
  const t = new Date(exp).getTime();
  return isNaN(t) ? 0 : t;
};

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
}

interface LocalTokenTracker {
  id: string;
  createdAt: number;
}

interface OpenEndedQuestionCardProps {
  q: OpenEndedQuestion;
  user: any;
  canModerate: boolean;
  onClose: (id: string) => void;
  onDelete: (id: string) => void;
  onStart: (id: string, duration: number) => void;
  onSubmit: (id: string, response: string) => void;
  onToggleResults: (id: string, visible: boolean) => void;
  onAdjustDuration: (id: string, duration: number) => void;
  initialCollapsed?: boolean;
  isInitiallyNew?: boolean;
  secondaryColor?: string;
  isProjector?: boolean;
  onOpenImageLightbox?: (imageUrl: string, title: string) => void;
  isStarting?: boolean;
  forceCollapsed?: boolean;
  onToggleCollapse?: (id: string, collapsed: boolean) => void;
  isDark?: boolean;
}

const OpenEndedQuestionCard: React.FC<OpenEndedQuestionCardProps> = ({ q, user, canModerate, onClose, onDelete, onStart, onSubmit, onToggleResults, onAdjustDuration, initialCollapsed = false, isInitiallyNew = false, secondaryColor, isProjector = false, onOpenImageLightbox, isStarting, forceCollapsed, onToggleCollapse, isDark: isDarkProp }) => {
  const isDark = isDarkProp !== undefined ? isDarkProp : (!canModerate && !isProjector);
  const [response, setResponse] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(isInitiallyNew ? false : (forceCollapsed ?? initialCollapsed));
  const responsesData = q.responses || {};
  const isDraft = q.started === false || (!q.started && !q.active && Object.values(q.responses || {}).length === 0);
  const myResponse = user ? responsesData[user.uid] : null;
  const totalResponses = Object.values(responsesData).length;
  const [timeLeft, setTimeLeft] = useState<number | null>(() => {
    if (!q.active || !q.expiresAt) return null;
    const now = Date.now();
    let expiresMs = getExpiresMs(q.expiresAt);
    return Math.max(0, Math.floor((expiresMs - now) / 1000));
  });

  const isTimeExpired = (timeLeft !== null && timeLeft <= 0) || (q.expiresAt ? getExpiresMs(q.expiresAt) <= Date.now() : false);
  const isEnded = !q.active && (q.expiresAt || q.started);
  const showResults = !!q.showResults || isTimeExpired || isEnded;

  useEffect(() => {
    if (!q.active || !q.expiresAt) {
      setTimeLeft(null);
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      let expiresMs = 0;
      const exp = q.expiresAt!;
      if (typeof exp.toMillis === 'function') {
        expiresMs = exp.toMillis();
      } else if (typeof exp.toDate === 'function') {
        expiresMs = exp.toDate().getTime();
      } else if (exp.seconds !== undefined) {
        expiresMs = exp.seconds * 1000;
      } else {
        expiresMs = new Date(exp as any).getTime();
      }
      const remaining = Math.max(0, Math.floor((expiresMs - now) / 1000));
      setTimeLeft(remaining);

      if (remaining === 0 && q.active && canModerate) {
        onClose(q.id);
      }
    };

    updateTimer();

    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [q.active, q.expiresAt, q.id, canModerate, onClose]);

  useEffect(() => {
    setIsCollapsed(forceCollapsed ?? initialCollapsed);
  }, [forceCollapsed, initialCollapsed]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!response.trim()) return;
    onSubmit(q.id, response.trim());
    setResponse('');
  };

  return (
    <div className={cn(
      "p-4 rounded-xl border-2 border-green-500 shadow-lg animate-in zoom-in-95 duration-200",
      isDark ? "bg-slate-900/95 text-slate-100" : "bg-white"
    )}>
      <div className="flex items-center justify-between gap-2 mb-3 min-w-0 w-full">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button 
            onClick={() => {
              const nextCollapsed = !isCollapsed;
              setIsCollapsed(nextCollapsed);
              onToggleCollapse?.(q.id, nextCollapsed);
            }}
            className={cn(
              "p-1 -ml-1 rounded transition-colors text-slate-400 hover:text-green-500 shrink-0",
              isDark ? "hover:bg-slate-800" : "hover:bg-slate-100"
            )}
          >
            {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
          <MessageSquare className="w-4 h-4 text-green-500 shrink-0" />
          <span className={cn("text-[10px] font-black uppercase tracking-widest truncate", isDark ? "text-slate-400" : "text-slate-500")}>Open Question</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isCollapsed && q.active && timeLeft !== null && timeLeft > 0 && (
            <div className={cn(
              "flex items-center gap-1.5 px-2 py-1 border rounded-lg text-xs font-mono font-black shrink-0",
              isDark ? "bg-red-950/60 border-red-800/60" : "bg-red-50 border-red-100",
              timeLeft > 10 ? (isDark ? 'text-slate-200' : 'text-slate-700') : 'text-red-500 animate-pulse'
            )}>
              <Timer className="w-3.5 h-3.5" />
              <span>Time Left: </span>
              {Math.floor(timeLeft / 60)}:{Math.floor(timeLeft % 60).toString().padStart(2, '0')}
            </div>
          )}
          {canModerate && (
            <>
              <button 
                onClick={() => onToggleResults(q.id, !showResults)}                
                className={`p-1 ${showResults ? 'text-green-500' : 'text-slate-400'} hover:text-green-500 mr-1 shrink-0`}
                title={showResults ? "Hide Results from Audience" : "Show Results to Audience"}
              >
                {showResults ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
              {q.active ? (
                <button 
                  onClick={() => onClose(q.id)} 
                  className="flex flex-col items-center p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors shrink-0" 
                  title="Stop Interaction (End Submissions)"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="text-[8px] font-black uppercase tracking-wider mt-0.5 leading-none">Stop</span>
                </button>
              ) : isDraft ? (
                <span className="text-[8px] font-bold text-green-500 uppercase shrink-0">Draft</span>
              ) : (
                <span className="text-[8px] font-bold text-red-500 uppercase shrink-0">Closed</span>
              )}
              {isDraft && (
                <button onClick={() => onDelete(q.id)} className="p-1 text-slate-400 hover:text-red-500 shrink-0" title="Delete Question">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <>
          <div className="mb-4">
            <h4 className={cn("font-bold text-lg", isDark ? "text-slate-100" : "text-slate-800")}>{q.prompt}</h4>
          </div>

          {q.fileUrl && (
            <div 
              onClick={(e) => {
                e.stopPropagation();
                onOpenImageLightbox?.(q.fileUrl!, `Slide Capture for Question: "${q.prompt}"`);
              }}
              className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-md hover:shadow-lg hover:border-green-500/50 transition-all cursor-pointer relative group/qimg max-w-xl mx-auto w-full aspect-video flex flex-col justify-between"
            >
              <div className="flex-1 w-full p-2.5 relative flex items-center justify-center bg-slate-950 overflow-hidden">
                <img 
                  src={q.fileUrl} 
                  alt="Pushed Slide" 
                  className="max-w-full max-h-full object-contain opacity-90 group-hover/qimg:opacity-100 transition-opacity duration-200" 
                />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/qimg:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                  <span className="px-3 py-1.5 bg-slate-900/90 text-white text-[10px] font-black uppercase tracking-wider rounded-lg border border-white/10 shadow-lg select-none">
                    Click to Inspect / Zoom
                  </span>
                </div>
              </div>
            </div>
          )}

          {q.active && timeLeft !== null && timeLeft > 0 && (
            <div className={cn(
              "mb-4 flex items-center justify-center gap-2.5 py-3 px-4 border rounded-2xl shadow-sm animate-pulse",
              isDark ? "bg-green-950/40 border-green-500/30" : "bg-green-50 border-green-200/40"
            )}>
              <Timer className={`w-6 h-6 ${timeLeft > 10 ? (isDark ? 'text-green-400' : 'text-green-600') : 'text-red-500 animate-spin'}`} />
              <span className={cn("text-xs uppercase font-black tracking-widest", isDark ? "text-slate-400" : "text-slate-500")}>Time Remaining:</span>
              <span className={`text-2xl font-black font-mono tracking-wider ${timeLeft > 10 ? (isDark ? 'text-slate-100' : 'text-slate-800') : 'text-red-500'}`}>
                {Math.floor(timeLeft / 60)}:{Math.floor(timeLeft % 60).toString().padStart(2, '0')}
              </span>
            </div>
          )}

          {isDraft && canModerate ? (
            <div className="space-y-4 py-2">
              <div className="flex flex-col items-center gap-3">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Set Duration</span>
                <div className="flex items-center gap-4">
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(q.id, Math.max(15, (q.duration || 60) - 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-full text-slate-600 transition-colors"
                  >
                    -
                  </button>
                  <span className="text-2xl font-black text-slate-800 font-mono w-20 text-center">
                    {Math.floor((q.duration || 60) / 60)}:{((q.duration || 60) % 60).toString().padStart(2, '0')}
                  </span>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(q.id, Math.min(180, (q.duration || 60) + 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-full text-slate-600 transition-colors"
                  >
                    +
                  </button>
                </div>
                <div className="flex gap-2 mt-1">
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(q.id, 60)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    1:00
                  </button>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(q.id, 120)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    2:00
                  </button>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(q.id, 180)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    3:00
                  </button>
                </div>

              </div>
              <button 
                onClick={() => onStart(q.id, q.duration || 60)}
                disabled={isStarting}
                className="w-full py-3 bg-green-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-black uppercase tracking-widest rounded-xl hover:bg-green-600 transition-all shadow-lg shadow-green-500/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isStarting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Start Question Now</span>}
              </button>
            </div>
          ) : (
            <>
              {q.active && !isTimeExpired && !canModerate && !isProjector ? (
                <form onSubmit={handleSubmit} className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={response}
                    onChange={e => setResponse(e.target.value)}
                    placeholder="Type your response..."
                    className="flex-1 px-3 py-2 border border-slate-700 bg-slate-800 text-slate-100 placeholder-slate-400 rounded-md text-sm focus:outline-none focus:border-green-500"
                  />
                  <button type="submit" className="px-4 py-2 bg-green-500 text-white rounded-md text-sm font-bold hover:bg-green-600">
                    Submit
                  </button>
                </form>
              ) : null}
              
              {showResults ? (
                <div className="mt-4 space-y-2">
                  {Object.values(responsesData).map((r, i) => (
                    <div key={i} className={cn("p-2 text-sm rounded shadow-sm", isDark ? "bg-slate-800 text-slate-200 border border-slate-700" : "bg-slate-50 text-slate-700")}>
                      {r}
                    </div>
                  ))}
                  {totalResponses === 0 && <span className="text-xs text-slate-400 italic">No responses yet.</span>}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {myResponse && !canModerate && (
                    <div className={cn("p-2 border text-sm rounded shadow-sm", isDark ? "bg-green-950/40 border-green-500/30 text-slate-200" : "bg-green-50 border-green-100 text-slate-700")}>
                      <span className={cn("font-bold", isDark ? "text-green-400" : "text-green-600")}>Your response:</span> {myResponse}
                    </div>
                  )}
                  <div className={cn("p-3 text-xs rounded-lg text-center italic border", isDark ? "bg-slate-800/70 text-slate-400 border-slate-700" : "bg-slate-100 text-slate-500 border-slate-200")}>
                      {canModerate ? (
                        <>
                          Responses are currently hidden from audience (<span style={{ color: secondaryColor }} className="text-sm font-black transition-colors duration-300">{totalResponses}</span> received)
                        </>
                      ) : "Results will be revealed by the presenter"}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
};

interface PollCardProps {
  poll: Poll;
  user: any;
  isChatOnly: boolean;
  canModerate: boolean;
  onVote: (pollId: string, option: string) => void;
  onToggleResults: (pollId: string, currentShow: boolean) => void;
  onClose: (pollId: string) => void;
  onDelete: (pollId: string) => void;
  onStart: (pollId: string, duration: number) => void;
  onAdjustDuration: (pollId: string, newDuration: number) => void;
  onAdjustOptions: (pollId: string, newOptions: string[]) => void;
  onMarkCorrect: (pollId: string, option: string) => void;
  initialCollapsed?: boolean;
  isInitiallyNew?: boolean;
  secondaryColor?: string;
  isProjector?: boolean;
  onOpenImageLightbox?: (imageUrl: string, title: string) => void;
  isStarting?: boolean;
  forceCollapsed?: boolean;
  onToggleCollapse?: (id: string, collapsed: boolean) => void;
  isDark?: boolean;
}

const PollCard: React.FC<PollCardProps> = ({ poll, user, isChatOnly, canModerate, onVote, onToggleResults, onClose, onDelete, onStart, onAdjustDuration, onAdjustOptions, onMarkCorrect, initialCollapsed = false, isInitiallyNew = false, secondaryColor, isProjector = false, onOpenImageLightbox, isStarting, forceCollapsed, onToggleCollapse, isDark: isDarkProp }) => {
  const isDark = isDarkProp !== undefined ? isDarkProp : (!canModerate && !isProjector);
  const totalVotes = Object.values(poll.votes || {}).reduce((a, b) => a + b, 0);
  const userVote = user && poll.voters ? poll.voters[user.uid] : null;
  const [timeLeft, setTimeLeft] = useState<number | null>(() => {
    if (!poll.active || !poll.expiresAt) return null;
    const now = Date.now();
    let expiresMs = 0;
    const exp = poll.expiresAt;
    if (typeof exp.toMillis === 'function') {
      expiresMs = exp.toMillis();
    } else if (typeof exp.toDate === 'function') {
      expiresMs = exp.toDate().getTime();
    } else if (exp.seconds !== undefined) {
      expiresMs = exp.seconds * 1000;
    } else {
      expiresMs = new Date(exp as any).getTime();
    }
    return Math.max(0, Math.floor((expiresMs - now) / 1000));
  });
  const [isCollapsed, setIsCollapsed] = useState(isInitiallyNew ? false : (forceCollapsed ?? initialCollapsed));

  useEffect(() => {
    setIsCollapsed(forceCollapsed ?? initialCollapsed);
  }, [forceCollapsed, initialCollapsed]);

  useEffect(() => {
    if (!poll.active || !poll.expiresAt) {
      setTimeLeft(null);
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      let expiresMs = 0;
      const exp = poll.expiresAt!;
      if (typeof exp.toMillis === 'function') {
        expiresMs = exp.toMillis();
      } else if (typeof exp.toDate === 'function') {
        expiresMs = exp.toDate().getTime();
      } else if (exp.seconds !== undefined) {
        expiresMs = exp.seconds * 1000;
      } else {
        expiresMs = new Date(exp as any).getTime();
      }
      const remaining = Math.max(0, Math.floor((expiresMs - now) / 1000));
      setTimeLeft(remaining);

      if (remaining === 0 && poll.active && canModerate) {
        onClose(poll.id);
      }
    };

    updateTimer();

    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [poll.active, poll.expiresAt, poll.id, canModerate, onClose]);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const isDraft = poll.started === false || (!poll.started && !poll.active && !poll.expiresAt);
  const isClosed = !poll.active && (poll.expiresAt || poll.started);
  const isTimeExpired = (timeLeft !== null && timeLeft <= 0) || (poll.expiresAt ? getExpiresMs(poll.expiresAt) <= Date.now() : false);
  const shouldShowResults = !!poll.showResults || isTimeExpired || isClosed;

  return (
    <div className={cn(
      "p-4 rounded-xl border-2 border-osu-orange shadow-lg animate-in zoom-in-95 duration-200",
      isDark ? "bg-slate-900/95 text-slate-100" : "bg-white"
    )}>
      <div className="flex items-center justify-between gap-2 mb-3 min-w-0 w-full">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button 
            onClick={() => {
              const nextCollapsed = !isCollapsed;
              setIsCollapsed(nextCollapsed);
              onToggleCollapse?.(poll.id, nextCollapsed);
            }}
            className={cn(
              "p-1 -ml-1 rounded transition-colors text-slate-400 hover:text-osu-orange shrink-0",
              isDark ? "hover:bg-slate-800" : "hover:bg-slate-100"
            )}
          >
            {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
          <BarChart2 className="w-4 h-4 text-osu-orange shrink-0" />
          <span className={cn("text-[10px] font-black uppercase tracking-widest truncate", isDark ? "text-slate-400" : "text-slate-500")}>Poll</span>
          {isCollapsed && timeLeft !== null && timeLeft > 0 && (
            <div className={cn(
              "flex items-center gap-1.5 ml-1 px-2 py-1 border rounded-lg text-xs font-mono font-black shrink-0",
              isDark ? "bg-red-950/60 border-red-800/60 text-red-400" : "bg-red-50 border-red-100 text-red-600"
            )}>
              <Timer className="w-3.5 h-3.5" />
              {formatTime(timeLeft)}
            </div>
          )}
          {isCollapsed && isDraft && canModerate && (
            <div className="flex items-center gap-1 ml-1 px-1.5 py-0.5 bg-orange-50 border border-orange-100 rounded text-[10px] font-bold text-osu-orange shrink-0">
              <Timer className="w-3 h-3" />
              {formatTime(poll.duration || 60)}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {canModerate && (
            <>
              <button 
                onClick={() => onToggleResults(poll.id, !shouldShowResults)}
                className={cn(
                  "p-1 rounded transition-colors mr-1 shrink-0",
                  shouldShowResults 
                    ? "text-green-600 hover:text-green-700" 
                    : "text-red-500 hover:text-red-600"
                )}
                title={shouldShowResults ? "Hide Results from Audience" : "Show Results to Audience"}
              >
                {shouldShowResults ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
              {poll.active ? (
                <button 
                  onClick={() => onClose(poll.id)} 
                  className="flex flex-col items-center p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors shrink-0" 
                  title="Stop Interaction (End Submissions)"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="text-[8px] font-black uppercase tracking-wider mt-0.5 leading-none">Stop</span>
                </button>
              ) : isDraft ? (
                <span className="text-[8px] font-bold text-orange-500 uppercase shrink-0">Draft</span>
              ) : (
                <span className="text-[8px] font-bold text-red-500 uppercase shrink-0">Closed</span>
              )}
              {isDraft && (
                <button onClick={() => onDelete(poll.id)} className="p-1 text-slate-400 hover:text-red-500 shrink-0" title="Delete Poll">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <>
          {poll.fileUrl && (
            <div 
              onClick={(e) => {
                e.stopPropagation();
                onOpenImageLightbox?.(poll.fileUrl!, `Slide Capture for MCQ Poll`);
              }}
              className="mb-3.5 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-md hover:shadow-lg hover:border-osu-orange/50 transition-all cursor-pointer relative group/pollimg max-w-xl mx-auto w-full aspect-video flex flex-col justify-between"
            >
              <div className="flex-1 w-full p-2.5 relative flex items-center justify-center bg-slate-950 overflow-hidden">
                <img 
                  src={poll.fileUrl} 
                  alt="Pushed Slide" 
                  className="max-w-full max-h-full object-contain opacity-90 group-hover/pollimg:opacity-100 transition-opacity duration-200" 
                />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/pollimg:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                  <span className="px-3 py-1.5 bg-slate-900/90 text-white text-[10px] font-black uppercase tracking-wider rounded-lg border border-white/10 shadow-lg select-none">
                    Click to Inspect / Zoom
                  </span>
                </div>
              </div>
            </div>
          )}

          {isDraft && canModerate ? (
            <div className="space-y-4 py-2">
              {(() => {
                const allLetters = ['A', 'B', 'C', 'D', 'E'];
                const activeOptions = (poll.options && poll.options.length > 0) ? poll.options : ['A', 'B', 'C', 'D'];
                const toggleOption = (letter: string) => {
                  const isCurrentlyActive = activeOptions.includes(letter);
                  if (isCurrentlyActive && activeOptions.length <= 1) return;
                  const nextOptions = isCurrentlyActive
                    ? activeOptions.filter(o => o !== letter)
                    : allLetters.filter(l => activeOptions.includes(l) || l === letter);
                  onAdjustOptions(poll.id, nextOptions);
                };
                return (
                  <div className="flex flex-col items-center gap-2 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Answer Options</span>
                      <span className="text-[10px] font-bold text-slate-400">({activeOptions.length})</span>
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      {allLetters.map((letter) => {
                        const isActive = activeOptions.includes(letter);
                        return (
                          <button
                            key={letter}
                            type="button"
                            disabled={isStarting}
                            onClick={() => toggleOption(letter)}
                            title={isActive ? `Deactivate option ${letter}` : `Activate option ${letter}`}
                            className={cn(
                              "w-9 h-9 rounded-full font-black text-sm flex items-center justify-center transition-all cursor-pointer disabled:opacity-50",
                              isActive
                                ? "bg-osu-orange text-white shadow-md shadow-orange-500/25 border border-osu-orange"
                                : "bg-slate-100 text-slate-400 border border-slate-200 hover:bg-slate-200 hover:text-slate-600"
                            )}
                          >
                            {letter}
                          </button>
                        );
                      })}
                    </div>
                    {activeOptions.length < 2 && (
                      <span className="text-[10px] font-semibold text-amber-600">Select at least 2 options</span>
                    )}
                  </div>
                );
              })()}
              <div className="flex flex-col items-center gap-3">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Set Duration</span>
                <div className="flex items-center gap-4">
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(poll.id, Math.max(15, (poll.duration || 60) - 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-full text-slate-600 transition-colors"
                  >
                    -
                  </button>
                  <span className="text-2xl font-black text-slate-800 font-mono w-20 text-center">
                    {formatTime(poll.duration || 60)}
                  </span>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(poll.id, Math.min(180, (poll.duration || 60) + 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-full text-slate-600 transition-colors"
                  >
                    +
                  </button>
                </div>
                <div className="flex gap-2 mt-1">
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(poll.id, 60)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    1:00
                  </button>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(poll.id, 120)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    2:00
                  </button>
                  <button 
                    disabled={isStarting}
                    onClick={() => onAdjustDuration(poll.id, 180)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    3:00
                  </button>
                </div>

              </div>
              <button 
                onClick={() => onStart(poll.id, poll.duration || 60)}
                disabled={isStarting || (poll.options && poll.options.length < 2)}
                className="w-full py-3 bg-osu-orange disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-black uppercase tracking-widest rounded-xl hover:bg-[#c03900] transition-all shadow-lg shadow-orange-500/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isStarting ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Start MCQ Now</span>}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {poll.active && timeLeft !== null && timeLeft > 0 && (
                <div className={cn(
                  "flex items-center justify-center gap-2.5 py-3 px-4 border rounded-2xl shadow-sm animate-pulse",
                  isDark ? "bg-orange-950/40 border-osu-orange/30" : "bg-orange-50 border-orange-200/40"
                )}>
                  <Timer className={`w-6 h-6 ${timeLeft > 10 ? 'text-osu-orange' : 'text-red-500 animate-spin'}`} />
                  <span className={cn("text-xs uppercase font-black tracking-widest", isDark ? "text-slate-400" : "text-slate-500")}>Time Remaining:</span>
                  <span className={`text-2xl font-black font-mono tracking-wider ${timeLeft > 10 ? (isDark ? 'text-slate-100' : 'text-slate-800') : 'text-red-500'}`}>
                    {formatTime(timeLeft)}
                  </span>
                </div>
              )}
              {poll.options.map(opt => {
                const count = poll.votes[opt] || 0;
                const percentage = totalVotes > 0 ? (count / totalVotes) * 100 : 0;
                const isSelected = userVote === opt;
                const isCorrect = poll.correctAnswer === opt;
                const hasCorrectAnswer = !!poll.correctAnswer;
                const canMarkCorrect = canModerate && (shouldShowResults || !poll.active);

                return (
                  <div key={opt} className="relative">
                    <button
                      disabled={isProjector || isTimeExpired || (!poll.active && !canMarkCorrect) || (poll.active && (!!userVote || !isChatOnly))}
                      onClick={() => {
                        if (isProjector) return;
                        if (canMarkCorrect) {
                          onMarkCorrect(poll.id, opt);
                        } else {
                          onVote(poll.id, opt);
                        }
                      }}
                      className={cn(
                        "w-full relative overflow-hidden flex items-center justify-between px-4 py-2 rounded-lg border transition-all",
                        isSelected 
                          ? (isDark ? "border-osu-orange bg-osu-orange/15" : "border-osu-orange bg-orange-50") 
                          : (isDark ? "border-slate-700 hover:border-osu-orange/60 bg-slate-800/80" : "border-slate-200 hover:border-osu-orange/50 bg-white"),
                        isProjector && "cursor-default pointer-events-none hover:border-slate-200 bg-white",
                        !poll.active && !canMarkCorrect && "opacity-80 cursor-default",
                        hasCorrectAnswer && isCorrect && (isDark ? "border-green-500 bg-green-950/40 ring-2 ring-green-500/20" : "border-green-500 bg-green-50/30 ring-2 ring-green-500/20"),
                        hasCorrectAnswer && !isCorrect && "border-red-500/50 grayscale-[0.5] opacity-70",
                        canMarkCorrect && !hasCorrectAnswer && "hover:border-green-500 cursor-pointer"
                      )}
                    >
                      {/* Result Bar */}
                      {shouldShowResults && (
                        <div 
                          className="absolute inset-y-0 left-0 bg-osu-orange/35 transition-all duration-700 z-0" 
                          style={{ width: `${percentage}%` }}
                        />
                      )}
                      
                      <div className="flex items-center gap-3 relative z-10">
                        <span className={cn(
                          "w-6 h-6 flex items-center justify-center rounded-full text-xs font-bold transition-colors", 
                          isSelected ? "bg-osu-orange text-white" : (isDark ? "bg-slate-700 text-slate-200" : "bg-slate-100 text-slate-600"),
                          hasCorrectAnswer && isCorrect && "bg-green-500 text-white",
                          hasCorrectAnswer && !isCorrect && (isDark ? "bg-slate-800 text-slate-500" : "bg-slate-100 text-slate-400")
                        )}>
                          {opt}
                        </span>
                        {isSelected && <CheckCircle2 className="w-3 h-3 text-osu-orange" />}
                        {hasCorrectAnswer && isCorrect && <CheckCircle2 className="w-3 h-3 text-green-500 ml-1" />}
                      </div>
                      
                      {shouldShowResults && (
                        <div className="flex items-center gap-2 relative z-10">
                          <span className="text-[10px] font-bold text-slate-400">{Math.round(percentage)}%</span>
                          <span className={cn("text-xs font-bold", isDark ? "text-slate-200" : "text-slate-700")}>{count}</span>
                        </div>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          
          {!isDraft && (
            <div className={cn("mt-3 pt-3 border-t flex justify-between items-center", isDark ? "border-slate-800" : "border-slate-100")}>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <span style={{ color: secondaryColor }} className="text-sm font-black transition-colors duration-300">{totalVotes}</span> Total Votes
              </span>
              {(shouldShowResults || !poll.active) && (
                <span className="text-[9px] font-bold text-red-500 uppercase tracking-wider">
                  {poll.correctAnswer ? "Correct Answer Set" : "Final Results"}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

interface WordCloudCardProps {
  cloud: WordCloud;
  user: any;
  isChatOnly: boolean;
  canModerate: boolean;
  onSubmit: (cloudId: string, word: string) => void;
  onToggleResults: (cloudId: string, currentShow: boolean) => void;
  onClose: (cloudId: string) => void;
  onDelete: (cloudId: string) => void;
  onStart: (cloudId: string, duration: number) => void;
  onAdjustDuration: (cloudId: string, newDuration: number) => void;
  initialCollapsed?: boolean;
  isInitiallyNew?: boolean;
  secondaryColor?: string;
  isProjector?: boolean;
  forceCollapsed?: boolean;
  onToggleCollapse?: (id: string, collapsed: boolean) => void;
  isDark?: boolean;
}

const WordCloudCard: React.FC<WordCloudCardProps> = ({ cloud, user, isChatOnly, canModerate, onSubmit, onToggleResults, onClose, onDelete, onStart, onAdjustDuration, initialCollapsed = false, isInitiallyNew = false, secondaryColor, isProjector = false, forceCollapsed, onToggleCollapse, isDark: isDarkProp }) => {
  const isDark = isDarkProp !== undefined ? isDarkProp : (!canModerate && !isProjector);
  const [word, setWord] = useState('');
  const [isCollapsed, setIsCollapsed] = useState(isInitiallyNew ? false : (forceCollapsed ?? initialCollapsed));
  const [timeLeft, setTimeLeft] = useState<number | null>(() => {
    if (!cloud.active || !cloud.expiresAt) return null;
    const now = Date.now();
    let expiresMs = 0;
    const exp = cloud.expiresAt;
    if (typeof exp.toMillis === 'function') {
      expiresMs = exp.toMillis();
    } else if (typeof exp.toDate === 'function') {
      expiresMs = exp.toDate().getTime();
    } else if (exp.seconds !== undefined) {
      expiresMs = exp.seconds * 1000;
    } else {
      expiresMs = new Date(exp as any).getTime();
    }
    return Math.max(0, Math.floor((expiresMs - now) / 1000));
  });

  useEffect(() => {
    setIsCollapsed(forceCollapsed ?? initialCollapsed);
  }, [forceCollapsed, initialCollapsed]);

  useEffect(() => {
    if (!cloud.active || !cloud.expiresAt) {
      setTimeLeft(null);
      return;
    }

    const updateTimer = () => {
      const now = Date.now();
      let expiresMs = 0;
      const exp = cloud.expiresAt!;
      if (typeof exp.toMillis === 'function') {
        expiresMs = exp.toMillis();
      } else if (typeof exp.toDate === 'function') {
        expiresMs = exp.toDate().getTime();
      } else if (exp.seconds !== undefined) {
        expiresMs = exp.seconds * 1000;
      } else {
        expiresMs = new Date(exp as any).getTime();
      }
      const remaining = Math.max(0, Math.floor((expiresMs - now) / 1000));
      setTimeLeft(remaining);

      if (remaining === 0 && cloud.active && canModerate) {
        onClose(cloud.id);
      }
    };

    updateTimer();

    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [cloud.active, cloud.expiresAt, cloud.id, canModerate, onClose]);

  const hasParticipated = user && cloud.participants ? cloud.participants[user.uid] : false;
  const totalWords = Object.values(cloud.words || {}).reduce((a, b) => a + b, 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!word.trim()) return;
    onSubmit(cloud.id, word.trim().toLowerCase());
    setWord('');
  };

  const maxCount = Math.max(...Object.values(cloud.words || { _: 0 }), 0);
  const getFontSize = (count: number) => {
    const minSize = 14;
    const maxSize = 40;
    if (maxCount <= 1) return minSize + (maxSize - minSize) / 2;
    return minSize + ((count - 1) / (maxCount - 1)) * (maxSize - minSize);
  };

  const colors = isDark
    ? ['#ff5722', '#38bdf8', '#facc15', '#fb923c', '#a78bfa', '#4ade80']
    : ['#ff3e00', '#1e293b', '#334155', '#ea580c', '#c2410c', '#0f172a'];
  const getWordColor = (wordStr: string) => {
    let hash = 0;
    for (let i = 0; i < wordStr.length; i++) {
      hash = wordStr.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  const isDraft = cloud.started === false || (!cloud.started && !cloud.active && !cloud.expiresAt);
  const isTimeExpired = (timeLeft !== null && timeLeft <= 0) || (cloud.expiresAt ? getExpiresMs(cloud.expiresAt) <= Date.now() : false);
  const isEnded = !cloud.active && (cloud.expiresAt || cloud.started);
  const shouldShowResults = !!cloud.showResults || isTimeExpired || isEnded;

  return (
    <div className={cn(
      "p-4 rounded-xl border-2 border-blue-500 shadow-lg animate-in zoom-in-95 duration-200",
      isDark ? "bg-slate-900/95 text-slate-100" : "bg-white"
    )}>
      <div className="flex items-center justify-between gap-2 mb-3 min-w-0 w-full">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button 
            onClick={() => {
              const nextCollapsed = !isCollapsed;
              setIsCollapsed(nextCollapsed);
              onToggleCollapse?.(cloud.id, nextCollapsed);
            }}
            className={cn(
              "p-1 -ml-1 rounded transition-colors text-slate-400 hover:text-blue-500 shrink-0",
              isDark ? "hover:bg-slate-800" : "hover:bg-slate-100"
            )}
          >
            {isCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </button>
          <Cloud className="w-4 h-4 text-blue-500 shrink-0" />
          <span className={cn("text-[10px] font-black uppercase tracking-widest truncate", isDark ? "text-slate-400" : "text-slate-500")}>Word Cloud</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isCollapsed && cloud.active && timeLeft !== null && timeLeft > 0 && (
            <div className={cn(
              "flex items-center gap-1.5 px-2 py-1 border rounded-lg text-xs font-mono font-black shrink-0",
              isDark ? "bg-red-950/60 border-red-800/60" : "bg-red-50 border-red-100",
              timeLeft > 10 ? (isDark ? 'text-slate-200' : 'text-slate-700') : 'text-red-500 animate-pulse'
            )}>
              <Timer className="w-3.5 h-3.5" />
              <span>Time Left: </span>
              {Math.floor(timeLeft / 60)}:{Math.floor(timeLeft % 60).toString().padStart(2, '0')}
            </div>
          )}
          {canModerate && (
            <>
              <button 
                onClick={() => onToggleResults(cloud.id, !shouldShowResults)}
                className={cn(
                  "p-1 rounded transition-colors mr-1 shrink-0",
                  shouldShowResults 
                    ? "text-green-600 hover:text-green-700" 
                    : "text-red-500 hover:text-red-600"
                )}
                title={shouldShowResults ? "Hide Results from Audience" : "Show Results to Audience"}
              >
                {shouldShowResults ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              </button>
              {cloud.active ? (
                <button 
                  onClick={() => onClose(cloud.id)} 
                  className="flex flex-col items-center p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors shrink-0" 
                  title="Stop Interaction (End Submissions)"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="text-[8px] font-black uppercase tracking-wider mt-0.5 leading-none">Stop</span>
                </button>
              ) : isDraft ? (
                <span className="text-[8px] font-bold text-blue-500 uppercase shrink-0">Draft</span>
              ) : (
                <span className="text-[8px] font-bold text-red-500 uppercase shrink-0">Closed</span>
              )}
              {isDraft && (
                <button onClick={() => onDelete(cloud.id)} className="p-1 text-slate-400 hover:text-red-500 shrink-0" title="Delete Word Cloud">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!isCollapsed && (
        <>
          <div className="mb-4">
            <h4 className={cn("font-bold text-lg", isDark ? "text-slate-100" : "text-slate-800")}>{cloud.prompt}</h4>
          </div>

          {cloud.active && timeLeft !== null && timeLeft > 0 && (
            <div className={cn(
              "mb-4 flex items-center justify-center gap-2.5 py-3 px-4 border rounded-2xl shadow-sm animate-pulse",
              isDark ? "bg-blue-950/40 border-blue-500/30" : "bg-blue-50 border-blue-200/40"
            )}>
              <Timer className={`w-6 h-6 ${timeLeft > 10 ? (isDark ? 'text-blue-400' : 'text-blue-500') : 'text-red-500 animate-spin'}`} />
              <span className={cn("text-xs uppercase font-black tracking-widest", isDark ? "text-slate-400" : "text-slate-500")}>Time Remaining:</span>
              <span className={`text-2xl font-black font-mono tracking-wider ${timeLeft > 10 ? (isDark ? 'text-slate-100' : 'text-slate-800') : 'text-red-500'}`}>
                {Math.floor(timeLeft / 60)}:{Math.floor(timeLeft % 60).toString().padStart(2, '0')}
              </span>
            </div>
          )}

          {isDraft && canModerate ? (
            <div className="space-y-4 py-2">
              <div className="flex flex-col items-center gap-3">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Set Duration</span>
                <div className="flex items-center gap-4">
                  <button 
                    onClick={() => onAdjustDuration(cloud.id, Math.max(15, (cloud.duration || 60) - 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-full text-slate-600 transition-colors"
                  >
                    -
                  </button>
                  <span className="text-2xl font-black text-slate-800 font-mono w-20 text-center">
                    {Math.floor((cloud.duration || 60) / 60)}:{((cloud.duration || 60) % 60).toString().padStart(2, '0')}
                  </span>
                  <button 
                    onClick={() => onAdjustDuration(cloud.id, Math.min(120, (cloud.duration || 60) + 15))}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-full text-slate-600 transition-colors"
                  >
                    +
                  </button>
                </div>
                <div className="flex gap-2 mt-1">
                  <button 
                    onClick={() => onAdjustDuration(cloud.id, 60)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    1:00
                  </button>
                  <button 
                    onClick={() => onAdjustDuration(cloud.id, 120)}
                    className="px-2 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 rounded text-slate-600 transition-colors border border-slate-200"
                  >
                    2:00
                  </button>
                </div>
              </div>
              <button 
                onClick={() => onStart(cloud.id, cloud.duration || 60)}
                className="w-full py-3 bg-blue-500 text-white font-black uppercase tracking-widest rounded-xl hover:bg-blue-600 transition-all shadow-lg shadow-blue-500/20 active:scale-95"
              >
                Start Word Cloud Now
              </button>
            </div>
          ) : (
            <>
              {cloud.active && !isTimeExpired && !hasParticipated && isChatOnly && !isProjector && (
                <form onSubmit={handleSubmit} className="flex gap-2 mb-2">
                  <input
                    type="text"
                    value={word}
                    onChange={e => setWord(e.target.value)}
                    placeholder="Enter a word or short phrase..."
                    className="flex-1 px-3 py-2 border border-slate-700 bg-slate-800 text-slate-100 placeholder-slate-400 rounded-md text-sm focus:outline-none focus:border-blue-500"
                    maxLength={30}
                  />
                  <button type="submit" className="px-4 py-2 bg-blue-500 text-white rounded-md text-sm font-bold hover:bg-blue-600">
                    Submit
                  </button>
                </form>
              )}

              {hasParticipated && cloud.active && !isTimeExpired && isChatOnly && !isProjector && (
                <div className="text-xs text-slate-400 italic mb-2">You have submitted your response.</div>
              )}

              {shouldShowResults && (
                <div className={cn(
                  "mt-4 p-4 rounded-lg border min-h-[150px] flex flex-wrap items-center justify-center gap-x-4 gap-y-2",
                  isDark ? "bg-slate-800/80 border-slate-700" : "bg-slate-50 border-slate-100"
                )}>
                  {Object.keys(cloud.words || {}).length === 0 ? (
                    <span className="text-sm text-slate-400">No words submitted yet.</span>
                  ) : (
                    Object.entries(cloud.words || {}).map(([w, count]) => (
                      <span 
                        key={w} 
                        style={{ 
                          fontSize: `${getFontSize(count)}px`,
                          color: getWordColor(w),
                          opacity: 0.8 + (count / maxCount) * 0.2
                        }} 
                        className="font-bold leading-none text-center transition-all duration-500"
                      >
                        {w}
                      </span>
                    ))
                  )}
                </div>
              )}
            </>
          )}
          
          {!isDraft && (
            <div className={cn("mt-3 pt-3 border-t flex justify-between items-center", isDark ? "border-slate-800" : "border-slate-100")}>
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <span style={{ color: secondaryColor }} className="text-sm font-black transition-colors duration-300">{totalWords}</span> Total Submissions
              </span>
              {!cloud.active && <span className="text-[9px] font-bold text-red-500 uppercase tracking-wider">Final Results</span>}
            </div>
          )}
        </>
      )}
    </div>
  );
};

const formatFileSize = (bytes?: number) => {
  if (bytes === undefined || bytes === null) return '';
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

interface MessageCardProps {
  msg: Message;
  user: any;
  canModerate: boolean;
  onLike: (msg: Message) => void;
  onDelete: (msgId: string) => void;
  onTogglePin?: (msg: Message) => void;
  initialCollapsed?: boolean;
  isInitiallyNew?: boolean;
  isPresenter?: boolean;
  onFocus?: (msg: Message) => void;
  forceCollapsed?: boolean;
  onToggleCollapse?: (msgId: string, collapsed: boolean) => void;
  onOpenImageLightbox?: (imageUrl: string, title?: string) => void;
  isUnread?: boolean;
  isDark?: boolean;
}

const MessageCard: React.FC<MessageCardProps> = ({ 
  msg, 
  user, 
  canModerate, 
  onLike, 
  onDelete, 
  onTogglePin, 
  initialCollapsed = false, 
  isInitiallyNew = false,
  isPresenter = false,
  onFocus,
  forceCollapsed,
  onToggleCollapse,
  onOpenImageLightbox,
  isUnread = false,
  isDark = false
}) => {
  const [isCollapsed, setIsCollapsed] = useState(
    isInitiallyNew ? false : (isUnread ? false : (forceCollapsed ?? initialCollapsed))
  );

  useEffect(() => {
    setIsCollapsed(isUnread ? false : (forceCollapsed ?? initialCollapsed));
  }, [forceCollapsed, initialCollapsed, isUnread]);

  // Determine if this is a "new" message (within last 10 seconds) to trigger pulsation
  const isPulsingNew = !msg.timestamp || (Date.now() - msg.timestamp.toMillis() < 10000);
  const hasUrl = useMemo(() => hasUrlInText(msg.text), [msg.text]);
  const hasAttachment = Boolean(msg.fileUrl && !msg.isPushedSlide);

  const handleCardClick = () => {
    if (canModerate) {
      onFocus?.(msg);
    }
  };

  return (
    <motion.div 
      initial={isPulsingNew ? {
        scale: 1,
        borderColor: hasUrl
          ? "rgb(59, 130, 246)"
          : isPresenter
            ? "rgb(168, 85, 247)"
            : (isDark ? "rgb(71, 85, 105)" : "rgb(254, 215, 170)")
      } : false}
      animate={isPulsingNew ? { 
        scale: [1, 1.04, 1, 1.04, 1],
        borderColor: hasUrl
          ? [
              "rgb(59, 130, 246)", 
              "rgb(37, 99, 235)", 
              "rgb(59, 130, 246)", 
              "rgb(37, 99, 235)", 
              "rgb(59, 130, 246)"
            ]
          : isPresenter 
            ? [
                "rgb(168, 85, 247)", 
                "rgb(147, 51, 234)", 
                "rgb(168, 85, 247)", 
                "rgb(147, 51, 234)", 
                "rgb(168, 85, 247)"
              ]
            : [
                isDark ? "rgb(71, 85, 105)" : "rgb(254, 215, 170)", 
                "rgb(255, 62, 0)", 
                isDark ? "rgb(71, 85, 105)" : "rgb(254, 215, 170)", 
                "rgb(255, 62, 0)", 
                isDark ? "rgb(71, 85, 105)" : "rgb(254, 215, 170)"
              ],
        boxShadow: hasUrl
          ? [
              "0 4px 6px -1px rgb(0 0 0 / 0.1)",
              "0 0 15px rgba(37, 99, 235, 0.45)",
              "0 4px 6px -1px rgb(0 0 0 / 0.1)",
              "0 0 15px rgba(37, 99, 235, 0.45)",
              "0 4px 6px -1px rgb(0 0 0 / 0.1)"
            ]
          : isPresenter
            ? [
                "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                "0 0 15px rgba(147, 51, 234, 0.45)",
                "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                "0 0 15px rgba(147, 51, 234, 0.45)",
                "0 4px 6px -1px rgb(0 0 0 / 0.1)"
              ]
            : [
                "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                "0 0 15px rgba(255, 62, 0, 0.4)",
                "0 4px 6px -1px rgb(0 0 0 / 0.1)",
                "0 0 15px rgba(255, 62, 0, 0.4)",
                "0 4px 6px -1px rgb(0 0 0 / 0.1)"
              ]
      } : false}
      transition={{ duration: 2, ease: "easeInOut" }}
      onClick={handleCardClick}
      title={canModerate ? "Click to spotlight / enlarge" : undefined}
      className={cn(
        "transition-all relative duration-300",
        canModerate && "cursor-pointer select-none",
        hasUrl
          ? (isDark
              ? "p-3 rounded-xl border-2 border-blue-500/80 bg-blue-950/55 shadow-md hover:border-blue-400"
              : "p-3 rounded-xl border-2 border-blue-500 bg-blue-100/75 shadow-md hover:border-blue-600 hover:shadow-lg")
          : isPresenter
            ? (isDark
                ? "p-3 rounded-xl border-2 border-purple-500/75 bg-purple-950/50 shadow-md hover:border-purple-400"
                : "p-3 rounded-xl border-2 border-purple-500 bg-purple-100/75 shadow-md hover:border-purple-600 hover:shadow-lg")
            : (isDark
                ? "p-3 rounded-xl border border-slate-700/80 bg-slate-800/80 shadow-md hover:border-osu-orange/50"
                : "p-3 rounded-xl border border-orange-200 bg-orange-50 shadow-md hover:border-orange-400 hover:shadow-lg"),
        isCollapsed && "py-2"
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button 
            onClick={(e) => { 
              e.stopPropagation(); 
              const nextCollapsed = !isCollapsed;
              setIsCollapsed(nextCollapsed); 
              onToggleCollapse?.(msg.id, nextCollapsed);
            }}
            className={cn(
              "p-1 -ml-1 rounded transition-colors text-slate-400 focus:outline-none",
              hasUrl
                ? (isDark ? "hover:bg-blue-900/50 hover:text-blue-300" : "hover:bg-blue-200/70 hover:text-blue-700")
                : isPresenter 
                  ? (isDark ? "hover:bg-purple-900/50 hover:text-purple-300" : "hover:bg-purple-200/70 hover:text-purple-700") 
                  : (isDark ? "hover:bg-slate-700 hover:text-osu-orange" : "hover:bg-orange-100 hover:text-osu-orange")
            )}
          >
            {isCollapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>
          <div className="flex flex-col min-w-0 flex-1">
            <span className={cn(
              "text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 flex-wrap transition-all duration-300",
              hasUrl
                ? (isDark ? "text-blue-300" : "text-blue-700")
                : isPresenter
                  ? (isDark ? "text-purple-300" : "text-purple-700")
                  : (isDark ? "text-slate-400" : "text-slate-500")
            )}>
              <span className="truncate max-w-[120px]">{msg.userName}</span>
              {isPresenter && (
                <span className={cn(
                  "inline-flex items-center gap-0.5 text-white font-black rounded-full uppercase tracking-wider shrink-0 text-[8px] px-1.5 py-0.5",
                  hasUrl ? "bg-blue-600" : "bg-purple-600"
                )}>
                  Presenter
                </span>
              )}
              {hasUrl && (
                <span className={cn(
                  "inline-flex items-center gap-0.5 font-black rounded-full uppercase tracking-wider shrink-0 text-[8px] px-1.5 py-0.5",
                  isDark
                    ? "bg-blue-500/25 text-blue-200 border border-blue-400/40"
                    : "bg-white/90 text-blue-700 border border-blue-300"
                )}>
                  <Link2 className="w-2.5 h-2.5" />
                  Link
                </span>
              )}
              {hasAttachment && (
                <span className={cn(
                  "inline-flex items-center gap-0.5 font-black rounded-full uppercase tracking-wider shrink-0 text-[8px] px-1.5 py-0.5",
                  hasUrl
                    ? (isDark
                        ? "bg-blue-500/25 text-blue-200 border border-blue-400/40"
                        : "bg-white/90 text-blue-700 border border-blue-300")
                    : isPresenter
                      ? (isDark
                          ? "bg-purple-500/25 text-purple-200 border border-purple-400/40"
                          : "bg-white/90 text-purple-700 border border-purple-300")
                      : (isDark
                          ? "bg-slate-700/80 text-slate-200 border border-slate-500/50"
                          : "bg-white/90 text-orange-700 border border-orange-300")
                )}>
                  <Paperclip className="w-2.5 h-2.5" />
                  Attachment
                </span>
              )}
              {canModerate && isUnread && (
                <span className="inline-flex items-center bg-red-100 text-red-600 font-extrabold px-1.5 py-0.5 rounded text-[8px] border border-red-200/50 uppercase tracking-wider">
                  Unread
                </span>
              )}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0 ml-2">
          <button
            onClick={(e) => { e.stopPropagation(); onLike(msg); }}
            className={cn(
              "flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors border focus:outline-none",
              (msg.likes || 0) > 0 
                ? "bg-yellow-400 text-slate-900 border-yellow-500 shadow-sm" 
                : (isDark
                    ? "bg-slate-900/60 text-slate-400 border-slate-700/60 hover:bg-slate-700 hover:text-slate-200"
                    : "bg-white/60 text-slate-500 border-transparent hover:bg-white hover:text-slate-700")
            )}
            title={msg.likedBy?.includes(user?.uid || '') ? "Unlike" : "Like"}
          >
            <ThumbsUp className={cn("w-3 h-3", msg.likedBy?.includes(user?.uid || '') && "fill-current")} />
            {msg.likes || 0}
          </button>
          {canModerate && (
            <button
              onClick={(e) => { e.stopPropagation(); onTogglePin?.(msg); }}
              className={cn(
                "p-1 rounded-md transition-colors flex-shrink-0 focus:outline-none hover:bg-black/5",
                msg.isPinned 
                  ? "text-amber-500 hover:text-amber-600" 
                  : "text-slate-350 hover:text-slate-500"
              )}
              title={msg.isPinned ? "Unpin Message" : "Pin Message"}
            >
              <Pin className={cn("w-3.5 h-3.5", msg.isPinned && "fill-current")} />
            </button>
          )}
          {canModerate && (
            <button
              onClick={(e) => { e.stopPropagation(); onDelete(msg.id); }}
              className="p-1 rounded-md text-slate-350 hover:text-red-500 hover:bg-red-50 transition-colors flex-shrink-0 focus:outline-none"
              title="Delete Message"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      {!isCollapsed && (
        <>
          {canModerate ? (
            /* Presenter layout: comment text left-aligned, slide badge right-aligned */
            <div className="flex items-start justify-between gap-3 w-full text-slate-800 text-sm mb-2">
              {msg.text && (
                <span className="font-bold text-left flex-1 min-w-0 break-words leading-relaxed">
                  {renderTextWithLinks(msg.text, isDark)}
                </span>
              )}
              {(msg.slide !== undefined && msg.slide !== null) && (
                <span className={cn(
                  "inline-flex items-center shrink-0 px-2.5 py-0.5 rounded-full text-[9px] font-black text-white border border-white/20 uppercase tracking-widest transition-all duration-300 shadow-sm",
                  hasUrl
                    ? "bg-blue-600 shadow-[0_2px_4px_rgba(37,99,235,0.25)]"
                    : isPresenter 
                      ? "bg-purple-600 shadow-[0_2px_4px_rgba(147,51,234,0.25)]"
                      : "bg-osu-orange shadow-[0_2px_4px_rgba(255,62,0,0.2)]"
                )}>
                  Slide {msg.slide}
                </span>
              )}
            </div>
          ) : (
            /* Student view layout: original inline flow */
            <div className={cn("leading-relaxed transition-all duration-300 text-sm mb-2", isDark ? "text-slate-100" : "text-slate-800")}>
              {msg.text && (
                <span className="font-bold">
                  {renderTextWithLinks(msg.text, isDark)}
                </span>
              )}
              {(msg.slide !== undefined && msg.slide !== null) && (
                <span className={cn(
                  "inline-flex items-center ml-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white border uppercase tracking-wider transition-all duration-300",
                  isDark ? "border-white/20" : "border-2 border-white",
                  hasUrl
                    ? "bg-blue-600 shadow-[0_2px_4px_rgba(37,99,235,0.3)]"
                    : isPresenter 
                      ? "bg-purple-600 shadow-[0_2px_4px_rgba(147,51,234,0.3)]"
                      : "bg-[#ff3e00] shadow-[0_2px_4px_rgba(255,62,0,0.3)]"
                )}>
                  Slide {msg.slide}
                </span>
              )}
            </div>
          )}

          {msg.fileUrl && (
            msg.isPushedSlide ? (
              <div 
                onClick={(e) => { 
                  e.stopPropagation(); 
                  onOpenImageLightbox?.(msg.fileUrl!, msg.text || "Pushed Slide"); 
                }}
                className="mt-3 overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-md hover:shadow-lg hover:border-osu-orange/50 transition-all cursor-pointer relative group/img max-w-xl mx-auto w-full aspect-video flex flex-col justify-between"
              >
                <div className="flex-1 w-full p-3.5 relative flex items-center justify-center bg-slate-950 overflow-hidden">
                  <img 
                    src={msg.fileUrl} 
                    alt="Pushed Slide" 
                    className="max-w-full max-h-full object-contain opacity-90 group-hover/img:opacity-100 transition-opacity duration-200" 
                  />
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                    <span className="px-3 py-1.5 bg-slate-900/90 text-white text-[10px] font-black uppercase tracking-wider rounded-lg border border-white/10 shadow-lg select-none">
                      Click to Inspect / Zoom
                    </span>
                  </div>
                </div>
                <div className="p-2.5 bg-slate-900 border-t border-white/5 flex items-center justify-between text-white select-none shrink-0">
                  <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">Pushed Slide Preview</span>
                  <span className="text-[9px] text-osu-orange font-bold uppercase tracking-wider group-hover/img:underline">Zoom In</span>
                </div>
              </div>
            ) : (
              <div className={cn(
                "mt-2.5 p-3 rounded-xl border flex items-center justify-between gap-3 shadow-sm hover:shadow-md transition-all group/doc",
                hasUrl ? "hover:border-blue-400" : "hover:border-purple-400",
                isDark ? "bg-slate-900/90 border-slate-700" : "bg-white/95 border-slate-200/80"
              )}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={cn(
                    "p-2 rounded-lg transition-colors flex items-center justify-center shrink-0",
                    hasUrl
                      ? (isDark ? "bg-blue-950 text-blue-400 group-hover/doc:bg-blue-900" : "bg-blue-50 text-blue-600 group-hover/doc:bg-blue-100 group-hover/doc:text-blue-700")
                      : (isDark ? "bg-purple-950 text-purple-400 group-hover/doc:bg-purple-900" : "bg-purple-50 text-purple-600 group-hover/doc:bg-purple-100 group-hover/doc:text-purple-700")
                  )}>
                    <Download className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex flex-col items-start">
                    <span className={cn("font-bold truncate block w-full text-xs max-w-[130px]", isDark ? "text-slate-100" : "text-slate-800")} title={msg.fileName}>
                      {msg.fileName || "Shared Document"}
                    </span>
                    {msg.fileSize !== undefined && msg.fileSize !== null && (
                      <span className="text-[9px] text-slate-400 font-semibold mt-0.5 block">
                        {formatFileSize(msg.fileSize)}
                      </span>
                    )}
                  </div>
                </div>
                <a
                  href={msg.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={msg.fileName || "download"}
                  className={cn(
                    "shrink-0 px-2.5 py-1.5 active:scale-[0.97] text-white rounded-lg transition-all shadow-sm flex items-center justify-center gap-1 text-[10px] font-extrabold uppercase tracking-wide select-none",
                    hasUrl ? "bg-blue-600 hover:bg-blue-700" : "bg-purple-600 hover:bg-purple-700"
                  )}
                  title="Download Document"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Download className="w-3 h-3" />
                  <span>Get</span>
                </a>
              </div>
            )
          )}

          {/* Diagnostic for missing slide */}
          {(msg.slide === undefined || msg.slide === null) && (
            <span className="text-[8px] text-slate-400 ml-1 italic block mt-1">
              (No slide data)
            </span>
          )}
          <div className="mt-2 text-slate-400 text-[9px] text-right">
            {msg.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </>
      )}
    </motion.div>
  );
};

interface ChatSidebarProps {
  isChatOnly?: boolean;
  presentation?: Presentation | null;
  logoUrl?: string;
  presentationLoaded?: boolean;
  showAttendance?: boolean;
  isProjector?: boolean;
  onJoinChange?: (joined: boolean) => void;
  onCollapseChat?: () => void;
  chatLayoutDirection?: 'left' | 'right';
  isCollapsedRail?: boolean;
  onUnreadActivityChange?: (info: { unreadCount: number; hasActiveActivity: boolean }) => void;
  themeMode?: 'dark' | 'light';
}

export const ChatSidebar: React.FC<ChatSidebarProps> = ({ isChatOnly = false, presentation = null, logoUrl, presentationLoaded = true, showAttendance = false, isProjector = false, onJoinChange, onCollapseChat, chatLayoutDirection = 'right', isCollapsedRail = false, onUnreadActivityChange, themeMode = 'dark' }) => {
  const isDarkChat = isChatOnly && !isProjector && themeMode !== 'light';
  const [internalLogoUrl, setInternalLogoUrl] = useState<string | undefined | null>(null);
  const [secondaryColor, setSecondaryColor] = useState<string>('#ff3e00');

  useEffect(() => {
    if (logoUrl !== undefined) {
      setInternalLogoUrl(logoUrl);
    } else {
      const unsub = onSnapshot(doc(db, 'settings', 'global'), (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as GlobalSettings;
          setInternalLogoUrl(data.theme.logoUrl);
          if (data.theme.secondaryColor) {
            setSecondaryColor(data.theme.secondaryColor);
          }
        } else {
          setInternalLogoUrl(undefined);
        }
      });

      return () => unsub();
    }
  }, [logoUrl]);

  const { user } = useAuth();
  const { currentSlide } = useBridge();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState('');
  const [lightboxTitle, setLightboxTitle] = useState('');
  const canModerate = !isChatOnly && !isProjector; // Only the person in the main view (presenter) can moderate
  const canModerateChat = !isChatOnly && !isProjector; // Only the person in the main view can moderate chat
  const isAttendanceActive = !!(showAttendance && !presentation?.disableAttendance);

  console.log('ChatSidebar Render - User:', user?.email || 'Guest');
  const [messages, setMessages] = useState<Message[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [wordClouds, setWordClouds] = useState<WordCloud[]>([]);
  const [openEndedQuestions, setOpenEndedQuestions] = useState<OpenEndedQuestion[]>([]);

  // Reset all arrays when the presentation ID changes to ensure no visual lingering
  useEffect(() => {
    setMessages([]);
    setPolls([]);
    setWordClouds([]);
    setOpenEndedQuestions([]);
    setParticipantCount(0);
  }, [presentation?.id]);
  const [inputText, setInputText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isAllCollapsed, setIsAllCollapsed] = useState(false);
  const [isQRExpanded, setIsQRExpanded] = useState(false);
  const [isJoinHeaderVisible, setIsJoinHeaderVisible] = useState(false);

  // Projector QR Code Horizontal Resizer State & Handlers
  const [projectorQrHeight, setProjectorQrHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('activedeck_projector_qr_height');
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= 120 && val <= 650) {
          return val;
        }
      }
    } catch {}
    return 300;
  });
  const [isResizingQr, setIsResizingQr] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(320);
  const sidebarContainerRef = useRef<HTMLDivElement>(null);
  const qrStartHeightRef = useRef<number>(300);
  const qrStartYRef = useRef<number>(0);

  const handleMouseDownQrSplit = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingQr(true);
    qrStartYRef.current = e.clientY;
    qrStartHeightRef.current = projectorQrHeight;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  };

  const handleTouchStartQrSplit = (e: React.TouchEvent) => {
    setIsResizingQr(true);
    qrStartYRef.current = e.touches[0].clientY;
    qrStartHeightRef.current = projectorQrHeight;
  };

  const handleDoubleClickQrSplit = () => {
    setProjectorQrHeight(300);
    try {
      localStorage.setItem('activedeck_projector_qr_height', '300');
    } catch {}
  };

  useEffect(() => {
    if (!isResizingQr) return;

    const handleMouseMove = (moveEvent: MouseEvent | TouchEvent) => {
      const clientY = 'touches' in moveEvent 
        ? (moveEvent as TouchEvent).touches[0].clientY 
        : (moveEvent as MouseEvent).clientY;
      const deltaY = clientY - qrStartYRef.current;
      let newHeight = qrStartHeightRef.current + deltaY;

      const containerHeight = sidebarContainerRef.current?.getBoundingClientRect().height || window.innerHeight;
      const minH = 120;
      const maxH = Math.max(minH, containerHeight - 160);

      if (newHeight < minH) newHeight = minH;
      if (newHeight > maxH) newHeight = maxH;

      setProjectorQrHeight(Math.round(newHeight));
    };

    const handleMouseUp = () => {
      setIsResizingQr(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setProjectorQrHeight(current => {
        try {
          localStorage.setItem('activedeck_projector_qr_height', String(current));
        } catch {}
        return current;
      });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleMouseMove);
    window.addEventListener('touchend', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleMouseMove);
      window.removeEventListener('touchend', handleMouseUp);
    };
  }, [isResizingQr]);

  useEffect(() => {
    if (!isProjector) return;
    const el = sidebarContainerRef.current;
    if (!el) return;

    const updateSidebarWidth = () => {
      if (el.clientWidth > 0) {
        setSidebarWidth(el.clientWidth);
      }
    };

    updateSidebarWidth();
    const ro = new ResizeObserver(() => {
      updateSidebarWidth();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [isProjector]);

  // Non-circular deterministic QR code size that safely fills the card
  const computedQrSize = useMemo(() => {
    if (!isProjector) return 230;
    const hasCountdown = isAttendanceActive;
    const availW = Math.max(70, sidebarWidth - 28);
    const availH = Math.max(70, projectorQrHeight - (hasCountdown ? 54 : 40));
    return Math.floor(Math.min(availW, availH));
  }, [isProjector, sidebarWidth, projectorQrHeight, isAttendanceActive]);
  const [collapsedMessageIds, setCollapsedMessageIds] = useState<Record<string, boolean>>({});
  const [readMessageIds, setReadMessageIds] = useState<Record<string, boolean>>({});

  const hasInitializedFromPresentation = useRef(false);

  // Initialize presenter local UI state from Firestore on mount
  useEffect(() => {
    if (presentation && !hasInitializedFromPresentation.current) {
      if (presentation.qrExpanded !== undefined) {
        setIsQRExpanded(presentation.qrExpanded);
      }
      if (presentation.joinHeaderVisible !== undefined) {
        setIsJoinHeaderVisible(presentation.joinHeaderVisible);
      }
      if (presentation.chatAllCollapsed !== undefined) {
        setIsAllCollapsed(presentation.chatAllCollapsed);
      }
      if (presentation.chatCollapsedMessageIds !== undefined) {
        setCollapsedMessageIds(presentation.chatCollapsedMessageIds);
      }
      hasInitializedFromPresentation.current = true;
    }
  }, [presentation]);

  // Synchronize QR code enlargement and expand/collapse states to Firestore (presenter -> database)
  useEffect(() => {
    if (canModerate && presentation?.id && hasInitializedFromPresentation.current) {
      updateDoc(doc(db, 'presentations', presentation.id), {
        qrExpanded: isQRExpanded
      }).catch(err => console.error("Failed to update QR expanded state:", err));
    }
  }, [isQRExpanded, canModerate, presentation?.id]);

  useEffect(() => {
    if (canModerate && presentation?.id && hasInitializedFromPresentation.current) {
      updateDoc(doc(db, 'presentations', presentation.id), {
        joinHeaderVisible: isJoinHeaderVisible
      }).catch(err => console.error("Failed to update join header visibility state:", err));
    }
  }, [isJoinHeaderVisible, canModerate, presentation?.id]);

  useEffect(() => {
    if (canModerate && presentation?.id && hasInitializedFromPresentation.current) {
      updateDoc(doc(db, 'presentations', presentation.id), {
        chatAllCollapsed: isAllCollapsed
      }).catch(err => console.error("Failed to update bulk collapse state:", err));
    }
  }, [isAllCollapsed, canModerate, presentation?.id]);

  useEffect(() => {
    if (canModerate && presentation?.id && hasInitializedFromPresentation.current) {
      updateDoc(doc(db, 'presentations', presentation.id), {
        chatCollapsedMessageIds: collapsedMessageIds
      }).catch(err => console.error("Failed to update message collapse states:", err));
    }
  }, [collapsedMessageIds, canModerate, presentation?.id]);

  // Apply Firestore synced UI states to local states (projector <- database)
  useEffect(() => {
    if (isProjector && presentation) {
      if (presentation.qrExpanded !== undefined) {
        setIsQRExpanded(presentation.qrExpanded);
      }
      // Projector mode always keeps join code & QR code visible for the classroom audience
      setIsJoinHeaderVisible(true);
      if (presentation.chatAllCollapsed !== undefined) {
        setIsAllCollapsed(presentation.chatAllCollapsed);
      }
      if (presentation.chatCollapsedMessageIds !== undefined) {
        setCollapsedMessageIds(presentation.chatCollapsedMessageIds);
      } else {
        setCollapsedMessageIds({});
      }
    }
  }, [isProjector, presentation?.qrExpanded, presentation?.chatAllCollapsed, presentation?.chatCollapsedMessageIds]);

  // When bulk collapse/expand state changes, clear individual message overrides
  useEffect(() => {
    setCollapsedMessageIds({});
  }, [isAllCollapsed]);

  // ---------------------------------------------------------------------------
  // Auto-minimize ended and viewable interactive elements after 30 seconds,
  // or immediately when the presentation slide changes.
  // ---------------------------------------------------------------------------
  const autoMinimizeTimersRef = useRef<Record<string, NodeJS.Timeout>>({});
  const autoMinimizeStartTimesRef = useRef<Record<string, number>>({});
  const prevSlideRef = useRef<number | undefined | null>(undefined);
  const [nowTick, setNowTick] = useState(Date.now());
  const [localInteractiveEndedAt, setLocalInteractiveEndedAt] = useState<number | null>(null);

  const isItemActive = (item: Poll | OpenEndedQuestion | WordCloud): boolean => {
    if (!item.active) return false;
    if (item.expiresAt) {
      const exp = getExpiresMs(item.expiresAt);
      if (exp > 0 && exp <= nowTick) return false;
    }
    return true;
  };

  const hasActiveInteractive = 
    openEndedQuestions.some(isItemActive) || 
    polls.some(isItemActive) || 
    wordClouds.some(isItemActive);

  const prevHasActiveInteractiveRef = useRef(hasActiveInteractive);

  useEffect(() => {
    if (prevHasActiveInteractiveRef.current && !hasActiveInteractive) {
      setLocalInteractiveEndedAt(Date.now());
    }
    prevHasActiveInteractiveRef.current = hasActiveInteractive;
  }, [hasActiveInteractive]);

  // Determine the most recent time an interactive element ended (from Firestore closedAt / expiresAt or local transition)
  const latestInteractiveEndedAt = useMemo(() => {
    let latest = localInteractiveEndedAt || 0;
    const allItems: Array<Poll | OpenEndedQuestion | WordCloud> = [
      ...polls,
      ...wordClouds,
      ...openEndedQuestions
    ];

    for (const item of allItems) {
      const active = isItemActive(item);
      if (!active && (item.started || item.expiresAt || item.closedAt)) {
        let endedMs = 0;
        if (item.closedAt) {
          endedMs = getExpiresMs(item.closedAt);
        } else if (item.expiresAt) {
          const exp = getExpiresMs(item.expiresAt);
          if (exp > 0 && exp <= nowTick) {
            endedMs = exp;
          }
        }
        if (endedMs > latest) {
          latest = endedMs;
        }
      }
    }
    return latest > 0 ? latest : null;
  }, [polls, wordClouds, openEndedQuestions, localInteractiveEndedAt, nowTick]);

  const timeSinceInteractiveEnded = latestInteractiveEndedAt ? nowTick - latestInteractiveEndedAt : Infinity;
  const isWithinBuffer = !hasActiveInteractive && timeSinceInteractiveEnded >= 0 && timeSinceInteractiveEnded < INTERACTIVE_CHAT_BUFFER_MS;
  const bufferRemainingSeconds = isWithinBuffer ? Math.max(1, Math.ceil((INTERACTIVE_CHAT_BUFFER_MS - timeSinceInteractiveEnded) / 1000)) : 0;

  // 1-second ticker when active/expiring items exist or when in post-activity buffer to ensure precise countdown
  useEffect(() => {
    const hasActiveOrExpiring = polls.some(p => p.active || p.expiresAt) ||
      openEndedQuestions.some(q => q.active || q.expiresAt) ||
      wordClouds.some(w => w.active || w.expiresAt);

    const needsTicker = hasActiveOrExpiring || isWithinBuffer || (localInteractiveEndedAt !== null && (Date.now() - localInteractiveEndedAt < INTERACTIVE_CHAT_BUFFER_MS + 2000));

    if (!needsTicker) return;

    const interval = setInterval(() => {
      setNowTick(Date.now());
    }, 1000);

    return () => clearInterval(interval);
  }, [polls, openEndedQuestions, wordClouds, isWithinBuffer, localInteractiveEndedAt]);

  // Auto-close expired interactive items and display results automatically when countdown reaches 0
  useEffect(() => {
    if (!canModerate) return;
    const now = Date.now();

    polls.forEach(p => {
      if (p.active && p.expiresAt) {
        const expiresMs = getExpiresMs(p.expiresAt);
        if (expiresMs > 0 && expiresMs <= now) {
          handleClosePoll(p.id);
        }
      }
    });

    wordClouds.forEach(w => {
      if (w.active && w.expiresAt) {
        const expiresMs = getExpiresMs(w.expiresAt);
        if (expiresMs > 0 && expiresMs <= now) {
          handleCloseWordCloud(w.id);
        }
      }
    });

    openEndedQuestions.forEach(q => {
      if (q.active && q.expiresAt) {
        const expiresMs = getExpiresMs(q.expiresAt);
        if (expiresMs > 0 && expiresMs <= now) {
          handleCloseOpenEndedQuestion(q.id);
        }
      }
    });
  }, [polls, wordClouds, openEndedQuestions, canModerate, nowTick]);

  // Helper function to evaluate if an interactive element is ended & viewable to everyone
  const isInteractiveEndedAndViewable = (item: Poll | OpenEndedQuestion | WordCloud): boolean => {
    // Ignore unlaunched drafts
    if (item.started === false) return false;

    const expiresMs = getExpiresMs(item.expiresAt);
    const isTimeExpired = expiresMs > 0 && expiresMs <= Date.now();
    const isEnded = !item.active || isTimeExpired;

    return isEnded && (item.showResults || isEnded);
  };

  // 1. 30-second timer for ended and viewable interactive elements
  useEffect(() => {
    if (isProjector) return; // Projector screen keeps interactive elements expanded

    const allInteractiveItems: Array<Poll | OpenEndedQuestion | WordCloud> = [
      ...polls,
      ...openEndedQuestions,
      ...wordClouds
    ];

    const currentTimers = autoMinimizeTimersRef.current;
    const currentStartTimes = autoMinimizeStartTimesRef.current;

    allInteractiveItems.forEach((item) => {
      const endedViewable = isInteractiveEndedAndViewable(item);
      const isCollapsed = Boolean(collapsedMessageIds[item.id]);

      if (endedViewable && !isCollapsed) {
        if (!currentTimers[item.id]) {
          console.log(`[AutoMinimize] Starting 30s minimize timer for item ${item.id}`);
          currentStartTimes[item.id] = Date.now();
          currentTimers[item.id] = setTimeout(() => {
            console.log(`[AutoMinimize] 30s timer expired for item ${item.id}. Minimizing...`);
            setCollapsedMessageIds(prev => ({ ...prev, [item.id]: true }));
            delete currentTimers[item.id];
            delete currentStartTimes[item.id];
          }, 30000);
        }
      } else {
        if (currentTimers[item.id]) {
          clearTimeout(currentTimers[item.id]);
          delete currentTimers[item.id];
          delete currentStartTimes[item.id];
        }
      }
    });

    Object.keys(currentTimers).forEach((id) => {
      if (!allInteractiveItems.some(i => i.id === id)) {
        clearTimeout(currentTimers[id]);
        delete currentTimers[id];
        delete currentStartTimes[id];
      }
    });
  }, [polls, openEndedQuestions, wordClouds, collapsedMessageIds, nowTick]);

  // 2. Immediate minimization on Slide Change
  useEffect(() => {
    const activeSlide = currentSlide !== null ? currentSlide : (presentation?.currentSlide ?? null);
    if (activeSlide === null || activeSlide === undefined) return;

    if (prevSlideRef.current !== undefined && prevSlideRef.current !== null && prevSlideRef.current !== activeSlide) {
      console.log(`[AutoMinimize] Slide changed from ${prevSlideRef.current} to ${activeSlide}. Minimizing ended & viewable elements...`);
      const allInteractiveItems: Array<Poll | OpenEndedQuestion | WordCloud> = [
        ...polls,
        ...openEndedQuestions,
        ...wordClouds
      ];

      const toCollapse: Record<string, boolean> = {};
      let countToCollapse = 0;

      allInteractiveItems.forEach((item) => {
        if (isInteractiveEndedAndViewable(item) && !collapsedMessageIds[item.id]) {
          toCollapse[item.id] = true;
          countToCollapse++;

          if (autoMinimizeTimersRef.current[item.id]) {
            clearTimeout(autoMinimizeTimersRef.current[item.id]);
            delete autoMinimizeTimersRef.current[item.id];
            delete autoMinimizeStartTimesRef.current[item.id];
          }
        }
      });

      if (countToCollapse > 0) {
        console.log(`[AutoMinimize] Minimized ${countToCollapse} ended & viewable items on slide change.`);
        setCollapsedMessageIds(prev => ({ ...prev, ...toCollapse }));
      }
    }

    prevSlideRef.current = activeSlide;
  }, [currentSlide, presentation?.currentSlide, polls, openEndedQuestions, wordClouds, collapsedMessageIds]);

  // 3. Cleanup timers on component unmount
  useEffect(() => {
    return () => {
      Object.values(autoMinimizeTimersRef.current).forEach(t => clearTimeout(t));
      autoMinimizeTimersRef.current = {};
      autoMinimizeStartTimesRef.current = {};
    };
  }, []);

  const [showWordCloudModal, setShowWordCloudModal] = useState(false);
  const [showOpenEndedQuestionModal, setShowOpenEndedQuestionModal] = useState(false);
  const [wordCloudPrompt, setWordCloudPrompt] = useState('');
  const [openEndedQuestionPrompt, setOpenEndedQuestionPrompt] = useState('');
  const [pollDuration, setPollDuration] = useState(60); // Default 60 seconds
  const [participantCount, setParticipantCount] = useState(0);
  const [focusedMessage, setFocusedMessage] = useState<Message | null>(null);
  const [isLaunchingInteraction, setIsLaunchingInteraction] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [dragPosition, setDragPosition] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      setDragPosition((prev) => ({
        x: prev.x + e.clientX - dragStart.x,
        y: prev.y + e.clientY - dragStart.y,
      }));
      setDragStart({ x: e.clientX, y: e.clientY });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 0) return;
      const touch = e.touches[0];
      setDragPosition((prev) => ({
        x: prev.x + touch.clientX - dragStart.x,
        y: prev.y + touch.clientY - dragStart.y,
      }));
      setDragStart({ x: touch.clientX, y: touch.clientY });
    };

    const handleTouchEnd = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('touchmove', handleTouchMove);
    window.addEventListener('touchend', handleTouchEnd);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [isDragging, dragStart]);

  // Reset drag position back to centered when focused message changes
  useEffect(() => {
    if (focusedMessage === null) {
      setDragPosition({ x: 0, y: 0 });
    }
  }, [focusedMessage]);

  const handleDragMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX, y: e.clientY });
    e.preventDefault(); // Prevent text highlighting while dragging
  };

  const handleDragTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 0) return;
    setIsDragging(true);
    setDragStart({ x: e.touches[0].clientX, y: e.touches[0].clientY });
  };

  const scrollRef = useRef<HTMLDivElement>(null);

  const lastScrollWriteTimeRef = useRef<number>(0);
  const scrollThrottleTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const updateScrollRatio = (ratio: number) => {
    if (!presentation?.id) return;
    
    const now = Date.now();
    const timeSinceLastWrite = now - lastScrollWriteTimeRef.current;
    const throttleMs = 300;
    
    if (scrollThrottleTimeoutRef.current) {
      clearTimeout(scrollThrottleTimeoutRef.current);
      scrollThrottleTimeoutRef.current = null;
    }
    
    const performUpdate = async (val: number) => {
      try {
        lastScrollWriteTimeRef.current = Date.now();
        await updateDoc(doc(db, 'presentations', presentation.id), {
          chatScrollRatio: Number(val.toFixed(4))
        });
      } catch (err) {
        console.warn("Failed to update chat scroll ratio in Firebase:", err);
      }
    };
    
    if (timeSinceLastWrite >= throttleMs) {
      performUpdate(ratio);
    } else {
      scrollThrottleTimeoutRef.current = setTimeout(() => {
        performUpdate(ratio);
      }, throttleMs - timeSinceLastWrite);
    }
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isChatOnly || isProjector || !presentation?.id) return;
    
    const element = e.currentTarget;
    const maxScroll = element.scrollHeight - element.clientHeight;
    const ratio = maxScroll > 0 ? element.scrollTop / maxScroll : 0;
    
    updateScrollRatio(ratio);
  };

  // Synced scroll position for the projector screen
  useEffect(() => {
    if (isProjector && scrollRef.current && presentation?.chatScrollRatio !== undefined) {
      const element = scrollRef.current;
      const maxScroll = element.scrollHeight - element.clientHeight;
      if (maxScroll > 0) {
        const targetScrollTop = presentation.chatScrollRatio * maxScroll;
        if (Math.abs(element.scrollTop - targetScrollTop) > 2) {
          element.scrollTop = targetScrollTop;
        }
      }
    }
  }, [isProjector, presentation?.chatScrollRatio]);

  // Cleanup throttle timeout on unmount
  useEffect(() => {
    return () => {
      if (scrollThrottleTimeoutRef.current) {
        clearTimeout(scrollThrottleTimeoutRef.current);
      }
    };
  }, []);

  const pinnedMessages = messages.filter(m => m.isPinned);

  // Track unread messages and active polls/questions when chat sidebar is collapsed into a rail
  const lastSeenMessageCountRef = useRef<number>(0);
  useEffect(() => {
    if (!isCollapsedRail) {
      lastSeenMessageCountRef.current = messages.length;
      onUnreadActivityChange?.({ unreadCount: 0, hasActiveActivity: hasActiveInteractive });
    } else {
      const unreadMessages = Math.max(0, messages.length - lastSeenMessageCountRef.current);
      const activeCount =
        polls.filter(p => p.active).length +
        wordClouds.filter(w => w.active).length +
        openEndedQuestions.filter(q => q.active).length;
      onUnreadActivityChange?.({
        unreadCount: unreadMessages + activeCount,
        hasActiveActivity: hasActiveInteractive
      });
    }
  }, [isCollapsedRail, messages.length, polls, wordClouds, openEndedQuestions, hasActiveInteractive, onUnreadActivityChange]);

  // ... (some code)

  const captureAndUploadSlide = async (): Promise<string | undefined> => {
    const video = document.querySelector('video');
    if (!video) {
      console.warn("No active video element found to capture slide from.");
      return undefined;
    }

    return new Promise((resolve) => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        
        canvas.toBlob(async (blob) => {
          if (!blob) {
            resolve(undefined);
            return;
          }

          try {
            const fileId = Math.random().toString(36).substring(2, 11);
            const timestamp = Date.now();
            const fileName = `Slide_Capture_Interaction_${timestamp}.jpg`;
            const storagePath = `presentations/${presentation?.id}/documents/${fileId}_${fileName}`;
            const storageRef = ref(storage, storagePath);

            await uploadBytes(storageRef, blob);
            const downloadUrl = await getDownloadURL(storageRef);
            resolve(downloadUrl);
          } catch (error) {
            console.error("Failed to upload interaction slide capture:", error);
            resolve(undefined);
          }
        }, 'image/jpeg', 0.85);
      } catch (error) {
        console.error("Error capturing slide frame for interaction:", error);
        resolve(undefined);
      }
    });
  };

  const handleCreateOpenEndedQuestion = async (customPrompt?: string) => {
    const promptToUse = customPrompt || openEndedQuestionPrompt.trim();
    if (!presentation?.id || !canModerate || !promptToUse) return;
    setIsLaunchingInteraction(true);
    try {
      await addDoc(collection(db, 'openEndedQuestions'), {
        presentationId: presentation.id,
        prompt: promptToUse,
        responses: {},
        showResults: false,
        active: false,
        createdAt: serverTimestamp(),
        slide: currentSlide !== null ? currentSlide : (presentation.currentSlide || 0)
      });
      setShowOpenEndedQuestionModal(false);
      setOpenEndedQuestionPrompt('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'openEndedQuestions');
    } finally {
      setIsLaunchingInteraction(false);
    }
  };

  const [hasJoined, setHasJoined] = useState(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlPresId = urlParams.get('id');
    const savedPresId = localStorage.getItem('activeDeckJoinedPresentationId');
    const savedJoined = localStorage.getItem('activeDeckJoined') === 'true';
    if (urlPresId && savedPresId !== urlPresId) {
      localStorage.removeItem('activeDeckJoined');
      localStorage.removeItem('activeDeckGuestEmail');
      localStorage.removeItem('activeDeckGuestName');
      localStorage.removeItem('activeDeckJoinedPresentationId');
      return false;
    }
    return savedJoined;
  });
  const [guestEmail, setGuestEmail] = useState(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlPresId = urlParams.get('id');
    const savedPresId = localStorage.getItem('activeDeckJoinedPresentationId');
    if (urlPresId && savedPresId !== urlPresId) return '';
    return localStorage.getItem('activeDeckGuestEmail') || '';
  });
  const [guestName, setGuestName] = useState(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlPresId = urlParams.get('id');
    const savedPresId = localStorage.getItem('activeDeckJoinedPresentationId');
    if (urlPresId && savedPresId !== urlPresId) return '';
    return localStorage.getItem('activeDeckGuestName') || '';
  });
  const [joinEmailInput, setJoinEmailInput] = useState('');
  const [joinNameInput, setJoinNameInput] = useState('');
  const [isPostingAnonymously, setIsPostingAnonymously] = useState(false);
  const [shortUrl, setShortUrl] = useState('');

  useEffect(() => {
    if (onJoinChange) {
      onJoinChange(hasJoined);
    }
  }, [hasJoined, onJoinChange]);

  // Presenter states for token rotation
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [timeLeft, setTimeLeft] = useState(10);
  const [loadingToken, setLoadingToken] = useState(true);
  const lastTokenGenerationTimeRef = useRef<number>(Date.now());


  // Student states for token validation & check-in
  const urlParams = new URLSearchParams(window.location.search);
  const urlToken = urlParams.get('token');
  const [isValidatingToken, setIsValidatingToken] = useState(false);
  const [isTokenValid, setIsTokenValid] = useState<boolean | null>(null);
  const [tokenTimeLeft, setTokenTimeLeft] = useState<number | null>(null);
  const [attendanceStatus, setAttendanceStatus] = useState<'none' | 'success' | 'expired' | 'error'>('none');
  const [verifiedTokenData, setVerifiedTokenData] = useState<any>(null);
  const [showAttendanceBanner, setShowAttendanceBanner] = useState(true);
  const [iconTimeLeft, setIconTimeLeft] = useState<number | null>(null);

  // States for guest manual attendance check-in
  const [selectedIcon, setSelectedIcon] = useState<string | null>(null);
  const [iconGrid, setIconGrid] = useState<string[]>([]);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [ipAddress, setIpAddress] = useState('127.0.0.1');

  // Fetch client-side IP address on mount for manual check-ins
  useEffect(() => {
    if (!isChatOnly) return;
    const fetchIp = async () => {
      try {
        const res = await fetch('https://api.ipify.org?format=json');
        if (res.ok) {
          const data = await res.json();
          if (data.ip) {
            setIpAddress(data.ip);
          }
        }
      } catch (err) {
        console.warn('Failed to fetch client-side IP in ChatSidebar, using default fallback.', err);
      }
    };
    fetchIp();
  }, [isChatOnly]);

  // Student manual check-in heartbeat removed to allow unconditional 10s rotation

  // Ref for tracking tokens to clean up
  const generatedTokensRef = useRef<LocalTokenTracker[]>([]);

      // Sync bridge slide to Firestore (Only if in main view)
      useEffect(() => {
        if (!isChatOnly && presentation?.id && currentSlide !== null) {
          console.log('ChatSidebar: Syncing bridge slide to Firestore:', currentSlide);
          updateDoc(doc(db, 'presentations', presentation.id), {
            currentSlide: currentSlide
          }).catch(err => console.error('Failed to sync slide to Firestore:', err));
        }
      }, [currentSlide, presentation?.id, isChatOnly]);

  // Presenter Token Generation & Rotation Logic
  const generateUUID = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  const cleanExpiredTokens = async (currentTime: number) => {
    if (!presentation?.id) return;
    const tokensToClean = generatedTokensRef.current.filter(t => currentTime - t.createdAt >= 50000);
    
    for (const token of tokensToClean) {
      try {
        const expiredTokenRef = doc(db, 'presentations', presentation.id, 'attendance_tokens', token.id);
        await deleteDoc(expiredTokenRef);
        generatedTokensRef.current = generatedTokensRef.current.filter(t => t.id !== token.id);
      } catch (err) {
        console.error(`Failed to clean up expired token ${token.id}:`, err);
      }
    }
  };





  // Student Token Reset Effect when urlToken changes
  useEffect(() => {
    if (isChatOnly && urlToken) {
      setAttendanceStatus('none');
      setShowAttendanceBanner(true);
      setIsTokenValid(null);
      setTokenTimeLeft(null);
      setVerifiedTokenData(null);
    }
  }, [urlToken, isChatOnly]);

  // Student Token Validation Effect
  useEffect(() => {
    if (!isChatOnly || !urlToken || !presentation?.id || !showAttendance) return;

    const validateUrlToken = async () => {
      setIsValidatingToken(true);
      try {
        const tokenRef = doc(db, 'presentations', presentation.id, 'attendance_tokens', urlToken);
        const tokenSnap = await getDoc(tokenRef);

        if (!tokenSnap.exists()) {
          setIsTokenValid(false);
          setAttendanceStatus('expired');
          setIsValidatingToken(false);
          return;
        }

        const data = tokenSnap.data();
        const createdAt = data.createdAt as Timestamp;

        if (!createdAt) {
          setIsTokenValid(true);
          setVerifiedTokenData({ createdAt: Timestamp.now() });
          setTokenTimeLeft(45);
          setIsValidatingToken(false);
          return;
        }

        const tokenTime = createdAt.toMillis();
        const elapsed = (Date.now() - tokenTime) / 1000;

        if (elapsed >= 45) {
          setIsTokenValid(false);
          setAttendanceStatus('expired');
        } else {
          setIsTokenValid(true);
          setVerifiedTokenData(data);
          setTokenTimeLeft(Math.max(0, Math.ceil(45 - elapsed)));
        }
      } catch (err) {
        console.error('Error validating token in ChatSidebar:', err);
        setIsTokenValid(false);
      } finally {
        setIsValidatingToken(false);
      }
    };

    validateUrlToken();
  }, [isChatOnly, urlToken, presentation?.id]);

  // Student countdown timer for valid token
  useEffect(() => {
    if (!isTokenValid || tokenTimeLeft === null || !verifiedTokenData || attendanceStatus === 'success') return;

    const interval = setInterval(() => {
      const createdAt = verifiedTokenData.createdAt as Timestamp;
      if (!createdAt) return;

      const tokenTime = createdAt.toMillis();
      const elapsed = (Date.now() - tokenTime) / 1000;
      const remaining = Math.max(0, Math.ceil(45 - elapsed));

      setTokenTimeLeft(remaining);

      if (remaining <= 0) {
        setIsTokenValid(false);
        setAttendanceStatus(prev => prev === 'success' ? 'success' : 'expired');
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [isTokenValid, tokenTimeLeft, verifiedTokenData, attendanceStatus]);

  // Student background auto-check-in when already joined
  useEffect(() => {
    if (isChatOnly && hasJoined && isTokenValid && attendanceStatus === 'none' && guestEmail && presentation?.id) {
      const autoCheckIn = async () => {
        try {
          let activeInstitutionId = 'custom';
          let activeInstitutionName = 'Custom / Active Theme';
          let activeInstitutionDomain = '';
          try {
            const globalSnap = await getDoc(doc(db, 'settings', 'global'));
            if (globalSnap.exists()) {
              const gd = globalSnap.data();
              if (gd.activeInstitutionId) activeInstitutionId = gd.activeInstitutionId;
              if (gd.activeInstitutionName) activeInstitutionName = gd.activeInstitutionName;
              if (gd.activeInstitutionDomain) activeInstitutionDomain = gd.activeInstitutionDomain;
            }
          } catch (err) {
            console.error(err);
          }

          const studentEmail = guestEmail.trim().toLowerCase();

          // Strict domain restriction check
          const isDomainRestricted = presentation?.restrictToDomain !== false;
          if (isDomainRestricted && activeInstitutionDomain && activeInstitutionDomain.trim() !== '') {
            const requiredDomain = activeInstitutionDomain.trim().toLowerCase();
            if (!studentEmail.endsWith(`@${requiredDomain}`) && !studentEmail.endsWith(`.${requiredDomain}`)) {
              console.warn(`Blocking background auto-check-in: email ${studentEmail} does not match required domain ${requiredDomain}`);
              setAttendanceStatus('error');
              // Clear invalid session guest info so they are forced to re-join with a proper email
              setHasJoined(false);
              setGuestEmail('');
              setGuestName('');
              localStorage.removeItem('activeDeckJoined');
              localStorage.removeItem('activeDeckGuestEmail');
              localStorage.removeItem('activeDeckGuestName');
              localStorage.removeItem('activeDeckJoinedPresentationId');
              alert(`Access Denied: This session is restricted to verified email addresses ending with @${requiredDomain}.`);
              return;
            }
          }

          const attendanceRef = doc(db, 'presentations', presentation.id, 'attendance', studentEmail);
          await setDoc(attendanceRef, {
            name: guestName.trim(),
            email: studentEmail,
            checkedInAt: serverTimestamp(),
            scannedToken: urlToken,
            institutionId: activeInstitutionId,
            institutionName: activeInstitutionName
          });

          setAttendanceStatus('success');
          setShowAttendanceBanner(true);
        } catch (err) {
          console.error('Auto check-in error:', err);
          setAttendanceStatus('error');
        }
      };

      autoCheckIn();
    }
  }, [isChatOnly, hasJoined, isTokenValid, attendanceStatus, guestEmail, guestName, presentation?.id, urlToken]);

  // Check if session ID changed or ended, and log out if it does not match, is ended, or if the presentation is null
  useEffect(() => {
    if (isChatOnly && presentationLoaded) {
      const savedPresId = localStorage.getItem('activeDeckJoinedPresentationId');
      const savedJoined = localStorage.getItem('activeDeckJoined') === 'true';
      if (presentation === null || presentation.isEnded === true || (presentation as any).active === false || (presentation && savedPresId !== presentation.id)) {
        if (savedJoined) {
          const endingId = presentation?.id || savedPresId;
          if (endingId) {
            localStorage.setItem('activeDeckLastSessionId', endingId);
          }
          if (presentation?.pinCode) {
            localStorage.setItem('activeDeckLastSessionPin', presentation.pinCode);
          }
          if (presentation?.presenterEmail) {
            localStorage.setItem('activeDeckLastPresenterEmail', presentation.presenterEmail);
          }
          setHasJoined(false);
          setGuestEmail('');
          setGuestName('');
          setJoinEmailInput('');
          setJoinNameInput('');
          localStorage.removeItem('activeDeckJoined');
          localStorage.removeItem('activeDeckGuestEmail');
          localStorage.removeItem('activeDeckGuestName');
          localStorage.removeItem('activeDeckJoinedPresentationId');
        }
      }
    }
  }, [presentation, presentationLoaded, isChatOnly]);

  // Construct chat-only URL for QR code
  const baseUrl = window.location.origin + window.location.pathname;
  const chatOnlyUrl = presentation?.id ? `${baseUrl}?view=chat&id=${presentation.id}` : `${baseUrl}?view=chat`;
  const effectiveToken = activeToken || presentation?.attendanceToken || null;
  const dynamicChatUrl = presentation?.id && effectiveToken && isAttendanceActive
    ? `${window.location.origin}${window.location.pathname}?view=chat&id=${presentation.id}&token=${effectiveToken}`
    : chatOnlyUrl;

  useEffect(() => {
    if (!chatOnlyUrl) return;
    
    const fetchShortUrl = async () => {
      try {
        const response = await fetch(`/api/shorten?url=${encodeURIComponent(chatOnlyUrl)}`);
        if (response.ok) {
          const text = await response.text();
          setShortUrl(text);
        }
      } catch (error) {
        console.error("Failed to generate short URL:", error);
      }
    };
    
    fetchShortUrl();
  }, [chatOnlyUrl]);

  useEffect(() => {
    if (!presentation?.id) return;

    // Test connection
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        // Silently fail connection test
      }
    };
    testConnection();

    const q = query(
      collection(db, 'messages'), 
      where('presentationId', '==', presentation.id)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const msgs = snapshot.docs
        .map(doc => ({
          id: doc.id,
          ...doc.data({ serverTimestamps: 'estimate' })
        }))
        .filter((m: any) => !m.isBackgroundPreview) as Message[];
      
      // Sort client-side to avoid requiring a composite index
      msgs.sort((a, b) => {
        const timeA = a.timestamp?.toMillis() || 0;
        const timeB = b.timestamp?.toMillis() || 0;
        return timeA - timeB;
      });
      
      setMessages(msgs);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'messages');
    });

    // Listen to polls
    const pq = query(
      collection(db, 'polls'), 
      where('presentationId', '==', presentation.id)
    );
    const pUnsubscribe = onSnapshot(pq, (snapshot) => {
      const ps = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data({ serverTimestamps: 'estimate' })
      })) as Poll[];
      ps.sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
      setPolls(ps);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'polls');
    });

    // Listen to word clouds
    const wcq = query(
      collection(db, 'wordClouds'), 
      where('presentationId', '==', presentation.id)
    );
    const wcUnsubscribe = onSnapshot(wcq, (snapshot) => {
      const wcs = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data({ serverTimestamps: 'estimate' })
      })) as WordCloud[];
      wcs.sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
      setWordClouds(wcs);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'wordClouds');
    });

    // Listen to open-ended questions
    const oeqq = query(
      collection(db, 'openEndedQuestions'), 
      where('presentationId', '==', presentation.id)
    );
    const oeqUnsubscribe = onSnapshot(oeqq, (snapshot) => {
      const oeqs = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data({ serverTimestamps: 'estimate' })
      })) as OpenEndedQuestion[];
      oeqs.sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
      setOpenEndedQuestions(oeqs);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'openEndedQuestions');
    });

    // Listen to participant count
    const pq_count = query(
      collection(db, 'participants'),
      where('presentationId', '==', presentation.id)
    );
    const pCountUnsubscribe = onSnapshot(pq_count, (snapshot) => {
      setParticipantCount(snapshot.size);
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, 'participants');
    });

    return () => {
      unsubscribe();
      pUnsubscribe();
      wcUnsubscribe();
      oeqUnsubscribe();
      pCountUnsubscribe();
    };
  }, [presentation?.id]);

  // Update hasActivity to true if there is activity (messages, interactive elements, or participants)
  useEffect(() => {
    if (!canModerate || !presentation?.id || presentation.hasActivity) return;

    if (messages.length > 0 || polls.length > 0 || wordClouds.length > 0 || openEndedQuestions.length > 0 || participantCount > 0) {
      const presRef = doc(db, 'presentations', presentation.id);
      updateDoc(presRef, { hasActivity: true }).catch(err => {
        console.error('Failed to mark presentation active:', err);
      });
    }
  }, [canModerate, presentation?.id, presentation?.hasActivity, messages.length, polls.length, wordClouds.length, openEndedQuestions.length, participantCount]);

  // Register participant when joined
  // Register participant when joined (students only, not the presenter)
  useEffect(() => {
    if (hasJoined && user && presentation?.id && !canModerate) {
      const registerParticipant = async () => {
        try {
          const participantId = `${presentation.id}_${user.uid}`;
          await setDoc(doc(db, 'participants', participantId), {
            presentationId: presentation.id,
            userId: user.uid,
            joinedAt: serverTimestamp()
          });
        } catch (error) {
          console.error("Failed to register participant:", error);
        }
      };
      registerParticipant();
    }
  }, [hasJoined, user, presentation?.id, canModerate]);

  // Auto-scroll to bottom on new messages or interactive items
  useEffect(() => {
    if (scrollRef.current) {
      const element = scrollRef.current;
      element.scrollTop = element.scrollHeight;
      
      const timer = setTimeout(() => {
        element.scrollTop = element.scrollHeight;
      }, 100);
      
      return () => clearTimeout(timer);
    }
  }, [messages, polls, wordClouds, openEndedQuestions]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !user) return;
    if (isChatOnly && (presentation?.hideComments || hasActiveInteractive || isWithinBuffer)) return;

    try {
      const emailToSave = user.isAnonymous ? guestEmail : user.email;
      let userName = user.isAnonymous 
        ? (guestName || (guestEmail ? guestEmail.split('@')[0] : `Guest ${user.uid.slice(0, 4)}`)) 
        : user.displayName || 'User';

      if (!isChatOnly) {
        const presenterEmail = sessionStorage.getItem('activePresenterEmail');
        userName = presenterEmail ? presenterEmail.split('@')[0] : (user.displayName || 'Host');
      } else if (isPostingAnonymously) {
        userName = `Anonymous ${user.uid.slice(0, 4)}`;
      }

      const messageData: any = {
        text: inputText,
        userId: user.uid,
        userName: userName,
        timestamp: serverTimestamp(),
        isQuestion: true,
        presentationId: presentation?.id || 'default',
        presenterId: presentation?.presenterId || 'default',
        isPresenterPost: !isChatOnly,
      };

      console.log('ChatSidebar: Preparing to send message. Bridge currentSlide:', currentSlide, 'Presentation currentSlide:', presentation?.currentSlide);

      // Use bridge slide (presenter) or presentation slide (audience)
      const slideToSend = currentSlide !== null ? currentSlide : presentation?.currentSlide;
      
      if (slideToSend !== undefined && slideToSend !== null) {
        messageData.slide = slideToSend;
      }

      if (emailToSave) {
        messageData.userEmail = emailToSave;
      }

      await addDoc(collection(db, 'messages'), messageData);
      setInputText('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'messages');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    // 50MB file size limit
    const MAX_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      alert("File is too large. Maximum size is 50MB.");
      return;
    }

    try {
      setIsUploadingFile(true);

      const presentationId = presentation?.id || 'default';
      const fileId = generateUUID();
      const storagePath = `presentations/${presentationId}/documents/${fileId}_${file.name}`;
      const storageRef = ref(storage, storagePath);

      // Upload file to Firebase Storage
      await uploadBytes(storageRef, file);

      // Get public download URL
      const downloadUrl = await getDownloadURL(storageRef);

      const emailToSave = user.isAnonymous ? guestEmail : user.email;
      let userName = user.isAnonymous 
        ? (guestName || (guestEmail ? guestEmail.split('@')[0] : `Guest ${user.uid.slice(0, 4)}`)) 
        : (user.displayName || user.email?.split('@')[0] || 'Presenter');

      if (!isChatOnly) {
        const presenterEmail = sessionStorage.getItem('activePresenterEmail');
        userName = presenterEmail ? presenterEmail.split('@')[0] : (user.displayName || 'Host');
      }


      // Create special document share message in Firestore messages collection
      const messageData: any = {
        text: `Shared a document: ${file.name}`,
        userId: user.uid,
        userName: userName,
        timestamp: serverTimestamp(),
        isQuestion: false,
        presentationId: presentationId,
        presenterId: presentation?.presenterId || 'default',
        fileUrl: downloadUrl,
        fileName: file.name,
        fileSize: file.size,
        isPresenterPost: !isChatOnly,
      };

      const slideToSend = currentSlide !== null ? currentSlide : presentation?.currentSlide;
      if (slideToSend !== undefined && slideToSend !== null) {
        messageData.slide = slideToSend;
      }

      if (emailToSave) {
        messageData.userEmail = emailToSave;
      }

      await addDoc(collection(db, 'messages'), messageData);

      // Reset file input element
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (error) {
      console.error("Error uploading document:", error);
      alert("Failed to upload document. Please try again.");
    } finally {
      setIsUploadingFile(false);
    }
  };

  const generateNewToken = async () => {
    if (!presentation?.id) return;

    try {
      const newTokenId = generateUUID();
      const now = Date.now();
      lastTokenGenerationTimeRef.current = now;

      // Select a new random medical icon, avoiding the current one to ensure a visible change
      const prevIcon = presentation?.currentIcon || null;
      const availableIcons = prevIcon 
        ? MEDICAL_ICONS.filter(icon => icon !== prevIcon) 
        : MEDICAL_ICONS;
      const newIcon = availableIcons[Math.floor(Math.random() * availableIcons.length)];

      // Save token directly to the presentation document along with rotating icon details (merge true to not touch screen codes)
      const presRef = doc(db, 'presentations', presentation.id);
      await setDoc(presRef, {
        attendanceToken: newTokenId,
        currentIcon: newIcon,
        previousIcon: prevIcon || null,
        iconRotatedAt: now
      }, { merge: true });

      const tokenRef = doc(db, 'presentations', presentation.id, 'attendance_tokens', newTokenId);
      await setDoc(tokenRef, {
        createdAt: serverTimestamp()
      });

      setActiveToken(newTokenId);
      setLoadingToken(false);

      generatedTokensRef.current.push({ id: newTokenId, createdAt: now });
      cleanExpiredTokens(now);
    } catch (err) {
      console.error('Error generating attendance token in ChatSidebar:', err);
      setLoadingToken(false);
    }
  };

  // Regenerate student manual-join 20-icon grid unconditionally on currentIcon change to ensure immediate re-shuffle
  useEffect(() => {
    const currentVal = presentation?.currentIcon;
    const prevVal = presentation?.previousIcon;

    if (currentVal) {
      const grid = generateIconGrid(currentVal, prevVal);
      setIconGrid(grid);
    }
  }, [presentation?.currentIcon, presentation?.previousIcon]);

  // Reset student selected icon if it becomes completely invalid on icon rotation
  useEffect(() => {
    const currentVal = presentation?.currentIcon;
    const prevVal = presentation?.previousIcon;

    if (currentVal && selectedIcon) {
      if (selectedIcon !== currentVal && selectedIcon !== prevVal) {
        setSelectedIcon(null);
      }
    }
  }, [presentation?.currentIcon, presentation?.previousIcon, selectedIcon]);

  // Student-side live countdown timer for manual icon rotation (rotates every 10s in perfect sync with QR)
  useEffect(() => {
    if (!isChatOnly || !isAttendanceActive || urlToken) return;

    const currentIcon = presentation?.currentIcon;
    if (!currentIcon) {
      setIconTimeLeft(10);
      return;
    }

    const rotatedAt = presentation?.iconRotatedAt;
    let initialRemaining = 10;
    
    if (rotatedAt) {
      const elapsed = (Date.now() - rotatedAt) / 1000;
      if (elapsed >= 0 && elapsed <= 10) {
        initialRemaining = 10 - elapsed;
      }
    }
    
    setIconTimeLeft(Math.max(0.1, initialRemaining));
    const startTime = Date.now() - (10 - initialRemaining) * 1000;

    const interval = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      const remaining = Math.max(0, 10 - elapsed);
      setIconTimeLeft(remaining);
    }, 40);

    return () => clearInterval(interval);
  }, [isChatOnly, presentation?.currentIcon, presentation?.iconRotatedAt, isAttendanceActive, urlToken]);

  // Presenter Token Rotation and countdown effect (every 10s unified loop)
  useEffect(() => {
    if (isChatOnly || !presentation?.id || !isAttendanceActive) {
      setActiveToken(null);
      return;
    }

    generateNewToken();

    const interval = setInterval(() => {
      const now = Date.now();
      const elapsed = (now - lastTokenGenerationTimeRef.current) / 1000;

      if (elapsed >= 10) {
        generateNewToken();
        setTimeLeft(10);
      } else {
        setTimeLeft(Number((10 - elapsed).toFixed(1)));
      }
    }, 100);

    return () => {
      clearInterval(interval);
      const now = Date.now();
      cleanExpiredTokens(now + 100000);
    };
  }, [presentation?.id, isChatOnly, isAttendanceActive]);

  // Projector Mode: Sync activeToken from Firestore presentation document
  useEffect(() => {
    if (isProjector && presentation?.attendanceToken) {
      setActiveToken(presentation.attendanceToken);
    }
  }, [isProjector, presentation?.attendanceToken]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    
    const emailToSave = joinEmailInput.trim().toLowerCase();
    const nameToSave = joinNameInput.trim();

    setIsValidatingToken(true);

    // Fetch active institution details from settings/global first
    let activeInstitutionId = 'custom';
    let activeInstitutionName = 'Custom / Active Theme';
    let activeInstitutionDomain = '';
    try {
      const globalSnap = await getDoc(doc(db, 'settings', 'global'));
      if (globalSnap.exists()) {
        const globalData = globalSnap.data();
        if (globalData.activeInstitutionId) {
          activeInstitutionId = globalData.activeInstitutionId;
        }
        if (globalData.activeInstitutionName) {
          activeInstitutionName = globalData.activeInstitutionName;
        }
        if (globalData.activeInstitutionDomain) {
          activeInstitutionDomain = globalData.activeInstitutionDomain;
        }
      }
    } catch (err) {
      console.error('Error fetching global settings for institution info:', err);
    }

    // Strict domain restriction check right at entry
    const isDomainRestricted = presentation?.restrictToDomain !== false;
    if (isDomainRestricted && activeInstitutionDomain && activeInstitutionDomain.trim() !== '') {
      const requiredDomain = activeInstitutionDomain.trim().toLowerCase();
      if (!emailToSave.endsWith(`@${requiredDomain}`) && !emailToSave.endsWith(`.${requiredDomain}`)) {
        setJoinError(`Access Denied: This session is restricted to verified email addresses ending with @${requiredDomain}.`);
        setIsValidatingToken(false);
        return;
      }
    }

    // If manual attendance check is required
    const isAttendanceJoin = isAttendanceActive;
    if (isAttendanceJoin && !urlToken) {
      if (!presentation?.id) {
        setIsValidatingToken(false);
        return;
      }
      if (!selectedIcon) {
        setJoinError("Please select a Screen Icon.");
        setIsValidatingToken(false);
        return;
      }

      try {
        // Fetch presentation doc and validate screen icon
        const presRef = doc(db, 'presentations', presentation.id);
        const presSnap = await getDoc(presRef);
        if (!presSnap.exists()) {
          setJoinError("This presentation session is no longer active.");
          setIsValidatingToken(false);
          return;
        }
        const presData = presSnap.data();
        const currentIconVal = presData.currentIcon || '';
        const previousIconVal = presData.previousIcon || '';

        if (!selectedIcon || (selectedIcon !== currentIconVal && selectedIcon !== previousIconVal)) {
          setJoinError("Incorrect icon selected. Please look at the presenter's screen and choose the matching medical icon.");
          setIsValidatingToken(false);
          return;
        }

        // Write check-in directly to Firestore subcollection using the email as document ID
        const attendanceRef = doc(db, 'presentations', presentation.id, 'attendance', emailToSave);
        await setDoc(attendanceRef, {
          name: nameToSave,
          email: emailToSave,
          checkedInAt: serverTimestamp(),
          scannedToken: null,
          institutionId: activeInstitutionId,
          institutionName: activeInstitutionName,
          authMethod: 'URL',
          slide: presentation?.currentSlide !== undefined ? presentation.currentSlide : 0,
          ipAddress: ipAddress
        });

        // Set attendance states
        setAttendanceStatus('success');
        setShowAttendanceBanner(true);
      } catch (err: any) {
        console.error('Error recording manual attendance on join:', err);
        setJoinError("Failed to record attendance. Please try again.");
        setIsValidatingToken(false);
        return;
      } finally {
        setIsValidatingToken(false);
      }
    }

    // Now proceed with joining the chat
    setGuestEmail(emailToSave);
    setGuestName(nameToSave);
    setHasJoined(true);
    localStorage.setItem('activeDeckJoined', 'true');
    localStorage.setItem('activeDeckGuestEmail', emailToSave);
    localStorage.setItem('activeDeckGuestName', nameToSave);
    if (presentation?.id) {
      localStorage.setItem('activeDeckJoinedPresentationId', presentation.id);
    }

    // If they joined with a urlToken, validate it (this is the original QR code track)
    if (urlToken && presentation?.id && isAttendanceActive) {
      setIsValidatingToken(true);
      try {
        const tokenRef = doc(db, 'presentations', presentation.id, 'attendance_tokens', urlToken);
        const tokenSnap = await getDoc(tokenRef);
        
        if (!tokenSnap.exists()) {
          setAttendanceStatus('expired');
          setShowAttendanceBanner(true);
          return;
        }

        const data = tokenSnap.data();
        const createdAt = data.createdAt as Timestamp;

        const tokenTime = createdAt ? createdAt.toMillis() : Date.now();
        const elapsed = (Date.now() - tokenTime) / 1000;

        if (elapsed >= 45) {
          setAttendanceStatus('expired');
          setShowAttendanceBanner(true);
          return;
        }

        const attendanceRef = doc(db, 'presentations', presentation.id, 'attendance', emailToSave);
        await setDoc(attendanceRef, {
          name: nameToSave,
          email: emailToSave,
          checkedInAt: serverTimestamp(),
          scannedToken: urlToken,
          institutionId: activeInstitutionId,
          institutionName: activeInstitutionName,
          authMethod: 'QR',
          slide: presentation?.currentSlide !== undefined ? presentation.currentSlide : 0,
          ipAddress: ipAddress
        });

        setAttendanceStatus('success');
        setShowAttendanceBanner(true);
      } catch (err) {
        console.error('Error recording attendance on join:', err);
        setAttendanceStatus('error');
        setShowAttendanceBanner(true);
      } finally {
        setIsValidatingToken(false);
      }
    } else {
      // If we don't have QR validation to run, stop the validating spinner
      setIsValidatingToken(false);
    }
  };

  const handleLeave = () => {
    setHasJoined(false);
    setGuestEmail('');
    setGuestName('');
    setJoinEmailInput('');
    setJoinNameInput('');
    localStorage.removeItem('activeDeckJoined');
    localStorage.removeItem('activeDeckGuestEmail');
    localStorage.removeItem('activeDeckGuestName');
    localStorage.removeItem('activeDeckJoinedPresentationId');
  };

  const handleDeleteMessage = async (id: string) => {
    console.log('Attempting to delete message:', id, 'User:', user?.email, 'UID:', user?.uid);
    try {
      if (!canModerateChat) {
        console.warn("ActiveDeck delete protection: user is not a moderator. Blocked.");
        return;
      }
      await deleteDoc(doc(db, 'messages', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `messages/${id}`);
    }
  };

  const handleClearChat = async () => {
    try {
      const batch = writeBatch(db);
      messages.forEach((msg) => {
        batch.delete(doc(db, 'messages', msg.id));
      });
      await batch.commit();
      setShowClearConfirm(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'messages');
    }
  };

  const handleLikeMessage = async (msg: Message) => {
    if (!user) return;
    
    const messageRef = doc(db, 'messages', msg.id);
    const hasLiked = msg.likedBy?.includes(user.uid);

    try {
      if (hasLiked) {
        await updateDoc(messageRef, {
          likes: increment(-1),
          likedBy: arrayRemove(user.uid)
        });
      } else {
        await updateDoc(messageRef, {
          likes: increment(1),
          likedBy: arrayUnion(user.uid)
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `messages/${msg.id}`);
    }
  };

  const handleTogglePinMessage = async (msg: Message) => {
    if (!user || !canModerateChat) return;

    const messageRef = doc(db, 'messages', msg.id);
    const isPinned = msg.isPinned || false;

    try {
      if (isPinned) {
        // Unpinning the message. Update its timestamp to current server time
        // so it reappears as a new message at the bottom of the active chat.
        await updateDoc(messageRef, {
          isPinned: false,
          timestamp: serverTimestamp()
        });
      } else {
        // Pinning the message.
        await updateDoc(messageRef, {
          isPinned: true
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `messages/${msg.id}`);
    }
  };

  const handleDownloadWord = () => {
    const themeAccentColor = secondaryColor || '#ff3e00';

    const header = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset='utf-8'>
<title>ActiveDeck Chat & Poll Log</title>
<style>
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    color: #1e293b;
    margin: 40px;
    background-color: #f8fafc;
    line-height: 1.5;
  }
  .container {
    width: 100%;
    max-width: 720px;
    margin: 0 auto;
    background-color: #ffffff;
    border-radius: 8px;
    box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);
    text-align: left;
  }
  .header {
    border-bottom: 3px solid ${themeAccentColor};
    padding-bottom: 20px;
    margin-bottom: 30px;
    text-align: center;
  }
  .header h1 {
    font-size: 26px;
    margin: 0 0 8px 0;
    color: #0f172a;
    font-weight: 800;
    text-align: center;
  }
  .header p {
    font-size: 13px;
    color: #64748b;
    margin: 0;
    text-align: center;
  }
  .log-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 30px;
    table-layout: fixed;
  }
  .log-table th {
    background-color: #f1f5f9;
    color: #475569;
    font-weight: 700;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    padding: 12px 6px;
    border-bottom: 2px solid #cbd5e1;
  }
  .log-table td {
    padding: 12px 6px;
    border-bottom: 1px solid #e2e8f0;
    font-size: 13px;
    vertical-align: top;
    color: #334155;
    word-break: break-word;
    word-wrap: break-word;
  }
  .badge {
    display: inline-block;
    padding: 3px 8px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    white-space: nowrap;
  }
  .badge-message {
    background-color: #e0f2fe;
    color: #0369a1;
    border: 1px solid #bae6fd;
  }
  .badge-question {
    background-color: #fee2e2;
    color: #b91c1c;
    border: 1px solid #fca5a5;
  }
  .badge-slide {
    background-color: #f1f5f9;
    color: #475569;
    border: 1px solid #cbd5e1;
  }
  .badge-likes {
    background-color: #fef08a;
    color: #854d0e;
    border: 1px solid #fde047;
    margin-left: 4px;
  }
  .card {
    width: 100%;
    border-collapse: collapse;
    margin: 24px 0;
    background-color: #ffffff;
  }
  .card-mcq {
    border: 1px solid #fca5a5;
    border-left: 6px solid ${themeAccentColor};
    background-color: #fff5f2;
  }
  .card-wordcloud {
    border: 1px solid #93c5fd;
    border-left: 6px solid #3b82f6;
    background-color: #eff6ff;
  }
  .card-openended {
    border: 1px solid #6ee7b7;
    border-left: 6px solid #10b981;
    background-color: #f0fdf4;
  }
  .card-title {
    font-weight: 800;
    font-size: 15px;
    margin: 0 0 4px 0;
    color: #0f172a;
    text-align: center;
  }
  .card-subtitle {
    font-size: 13px;
    font-weight: 600;
    color: #334155;
    margin: 0 0 12px 0;
    text-align: center;
  }
  .card-meta {
    font-size: 11px;
    color: #64748b;
    margin: 0 0 16px 0;
    text-align: center;
  }
  .poll-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  .poll-table td {
    padding: 6px 10px;
    border: none;
    font-size: 13px;
    word-break: break-word;
    word-wrap: break-word;
  }
  .word-pill {
    display: inline-block;
    padding: 5px 10px;
    background-color: #ffffff;
    color: #1e293b;
    border: 1px solid #cbd5e1;
    border-radius: 16px;
    margin-right: 6px;
    margin-bottom: 6px;
    font-size: 12px;
    word-break: break-all;
  }
  .response-box {
    padding: 10px 14px;
    background-color: #ffffff;
    border-left: 3px solid #10b981;
    border-radius: 0 4px 4px 0;
    margin-bottom: 8px;
    font-style: italic;
    font-size: 13px;
    color: #334155;
    box-shadow: 0 1px 2px rgba(0,0,0,0.02);
    word-break: break-word;
    word-wrap: break-word;
  }
</style>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e293b; margin: 40px; background-color: #f8fafc; line-height: 1.5;">
  <!-- Centering Outer Layout Table with 100% width for Word compatibility -->
  <table align="center" width="100%" style="width: 100%; max-width: 720px; margin: 0 auto; border-collapse: collapse; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); text-align: left;">
    <tr>
      <td style="padding: 40px; border: none; vertical-align: top; background-color: #ffffff;">
        <div class="header" style="border-bottom: 3px solid ${themeAccentColor}; padding-bottom: 20px; margin-bottom: 30px; text-align: center;">
          <h1 style="font-size: 26px; margin: 0 0 8px 0; color: #0f172a; font-weight: 800; text-align: center;">ActiveDeck Session Activity Log</h1>
          <p style="font-size: 13px; color: #64748b; margin: 0; text-align: center;">Generated on ${new Date().toLocaleString()}</p>
        </div>`;

    const footer = "</td></tr></table></body></html>";
    
    const combinedItems = [
      ...messages.map(m => ({ ...m, type: 'message' as const })),
      ...polls.map(p => ({ ...p, type: 'poll' as const })),
      ...wordClouds.map(w => ({ ...w, type: 'wordCloud' as const })),
      ...openEndedQuestions.map(q => ({ ...q, type: 'openEnded' as const }))
    ].sort((a, b) => {
      const timeA = ((a as any).timestamp || (a as any).createdAt)?.toMillis() || 0;
      const timeB = ((b as any).timestamp || (b as any).createdAt)?.toMillis() || 0;
      return timeA - timeB;
    });

    let htmlContent = '';
    let isTableOpen = false;

    combinedItems.forEach(item => {
      if (item.type === 'message') {
        const m = item as Message;
        const dateObj = m.timestamp?.toDate() || new Date();
        const dateStr = dateObj.toLocaleDateString();
        const timeStr = dateObj.toLocaleTimeString();
        
        // Open table if not already open
        if (!isTableOpen) {
          htmlContent += `<table class="log-table" style="width: 100%; border-collapse: collapse; margin-bottom: 30px; table-layout: fixed;">
            <thead>
              <tr style="background-color: #f1f5f9;">
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: center; width: 10%;">Date</th>
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: center; width: 12%;">Time</th>
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: center; width: 8%;">Slide</th>
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: left; width: 13%;">Name</th>
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: left; width: 17%;">Email</th>
                <th style="background-color: #f1f5f9; color: #475569; font-weight: 700; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; padding: 12px 6px; border-bottom: 2px solid #cbd5e1; text-align: left; width: 40%;">Question / Message</th>
              </tr>
            </thead>
            <tbody>`;
          isTableOpen = true;
        }

        const slideBadge = m.slide !== undefined && m.slide !== null
          ? `<span class="badge badge-slide" style="display: inline-block; padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; background-color: #f1f5f9; color: #475569; border: 1px solid #cbd5e1;">Slide ${m.slide}</span>`
          : `-`;

        const likesBadge = m.likes 
          ? `<span class="badge badge-likes" style="display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; background-color: #fef08a; color: #854d0e; border: 1px solid #fde047; margin-left: 4px;">👍 ${m.likes}</span>`
          : '';

        const emailLink = m.userEmail
          ? `<a href="mailto:${m.userEmail}" style="color: #2563eb; text-decoration: none; border-bottom: 1px dotted #2563eb; word-break: break-all;">${m.userEmail}</a>`
          : '-';

        htmlContent += `<tr>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; text-align: center; word-break: break-word; word-wrap: break-word;">${dateStr}</td>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; text-align: center; word-break: break-word; word-wrap: break-word;">${timeStr}</td>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; text-align: center; word-break: break-word; word-wrap: break-word;">${slideBadge}</td>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; font-weight: 600; text-align: left; word-break: break-word; word-wrap: break-word;">${m.userName}</td>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; text-align: left; word-break: break-all; word-wrap: break-word;">${emailLink}</td>
          <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; color: #334155; text-align: left; word-break: break-word; word-wrap: break-word;"><strong>${formatHtmlTextWithLinks(m.text)}</strong>${likesBadge}</td>
        </tr>`;
      } else {
        // Close table if it was open
        if (isTableOpen) {
          htmlContent += `</tbody></table>`;
          isTableOpen = false;
        }

        if (item.type === 'poll') {
          const p = item as Poll;
          const dateObj = p.createdAt?.toDate() || new Date();
          const dateStr = dateObj.toLocaleDateString();
          const timeStr = dateObj.toLocaleTimeString();
          const slideStr = p.slide !== undefined ? ` [Slide ${p.slide}]` : '';
          const totalVotes = Object.values(p.votes || {}).reduce((a, b) => a + b, 0);

          let pollOptionsHtml = '';
          p.options.forEach(opt => {
            const count = p.votes[opt] || 0;
            const percentage = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
            const isCorrect = p.correctAnswer === opt;
            const correctBadge = isCorrect 
              ? `<span style="color: #10b981; font-weight: bold; margin-left: 8px; font-size: 12px;">✓ CORRECT ANSWER</span>` 
              : '';

            pollOptionsHtml += `<tr>
              <td style="width: 15%; font-weight: bold; padding: 6px 10px; border: none; font-size: 13px;">Option ${opt}</td>
              <td style="width: 50%; padding: 6px 10px; border: none;">
                <table style="width: 100%; border: 1px solid #cbd5e1; border-collapse: collapse; height: 16px;">
                  <tr>
                    <td style="width: ${percentage}%; background-color: ${themeAccentColor}; border: none; padding: 0; height: 16px;"></td>
                    <td style="width: ${100 - percentage}%; background-color: #f1f5f9; border: none; padding: 0; height: 16px;"></td>
                  </tr>
                </table>
              </td>
              <td style="width: 35%; padding: 6px 10px; border: none; font-size: 13px; word-break: break-word; word-wrap: break-word;">
                <strong>${count} votes</strong> (${percentage}%)${correctBadge}
              </td>
            </tr>`;
          });

          htmlContent += `<table class="card card-mcq" style="width: 100%; border-collapse: collapse; margin: 24px 0; background-color: #fff5f2; border: 1px solid #fca5a5; border-left: 6px solid ${themeAccentColor}; border-radius: 8px;">
            <tr>
              <td style="padding: 20px; border: none; text-align: left; vertical-align: top;">
                <h3 class="card-title" style="font-weight: 800; font-size: 15px; margin: 0 0 4px 0; color: #0f172a; text-align: center;">📊 MCQ POLL RESULTS</h3>
                <p class="card-meta" style="font-size: 11px; color: #64748b; margin: 0 0 16px 0; text-align: center;">Triggered on ${dateStr} at ${timeStr}${slideStr}</p>
                <table class="poll-table" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
                  ${pollOptionsHtml}
                </table>
                <p style="margin-top: 12px; margin-bottom: 0; font-size: 12px; font-weight: bold; color: #475569; text-align: center;">Total Votes: ${totalVotes}</p>
              </td>
            </tr>
          </table>`;

        } else if (item.type === 'wordCloud') {
          const w = item as WordCloud;
          const dateObj = w.createdAt?.toDate() || new Date();
          const dateStr = dateObj.toLocaleDateString();
          const timeStr = dateObj.toLocaleTimeString();
          const slideStr = w.slide !== undefined ? ` [Slide ${w.slide}]` : '';
          const totalWords = Object.values(w.words || {}).reduce((a, b) => a + b, 0);

          let wordPillsHtml = '';
          Object.entries(w.words || {}).sort((a, b) => b[1] - a[1]).forEach(([word, count]) => {
            wordPillsHtml += `<span class="word-pill" style="display: inline-block; padding: 5px 10px; background-color: #ffffff; color: #1e293b; border: 1px solid #cbd5e1; border-radius: 16px; margin-right: 6px; margin-bottom: 6px; font-size: 12px; word-break: break-all;">
              <strong>${word}</strong> (${count})
            </span>`;
          });

          htmlContent += `<table class="card card-wordcloud" style="width: 100%; border-collapse: collapse; margin: 24px 0; background-color: #eff6ff; border: 1px solid #93c5fd; border-left: 6px solid #3b82f6; border-radius: 8px;">
            <tr>
              <td style="padding: 20px; border: none; text-align: left; vertical-align: top;">
                <h3 class="card-title" style="font-weight: 800; font-size: 15px; margin: 0 0 4px 0; color: #0f172a; text-align: center;">☁️ WORD CLOUD RESULTS</h3>
                <p class="card-meta" style="font-size: 11px; color: #64748b; margin: 0 0 16px 0; text-align: center;">Triggered on ${dateStr} at ${timeStr}${slideStr}</p>
                <h4 class="card-subtitle" style="font-size: 13px; font-weight: 600; color: #334155; margin: 0 0 12px 0; text-align: center;">Prompt: "${w.prompt}"</h4>
                <div style="margin-top: 12px; margin-bottom: 12px; text-align: center;">
                  ${wordPillsHtml || '<p style="font-size: 13px; color: #64748b; font-style: italic; text-align: center;">No entries recorded</p>'}
                </div>
                <p style="margin-top: 12px; margin-bottom: 0; font-size: 12px; font-weight: bold; color: #475569; text-align: center;">Total Submissions: ${totalWords}</p>
              </td>
            </tr>
          </table>`;

        } else if (item.type === 'openEnded') {
          const q = item as OpenEndedQuestion;
          const dateObj = q.createdAt?.toDate() || new Date();
          const dateStr = dateObj.toLocaleDateString();
          const timeStr = dateObj.toLocaleTimeString();
          const slideStr = q.slide !== undefined ? ` [Slide ${q.slide}]` : '';
          const totalResponses = Object.values(q.responses || {}).length;

          let responsesHtml = '';
          Object.values(q.responses || {}).forEach(response => {
            responsesHtml += `<div class="response-box" style="padding: 10px 14px; background-color: #ffffff; border-left: 3px solid #10b981; border-radius: 0 4px 4px 0; margin-bottom: 8px; font-style: italic; font-size: 13px; color: #334155; border-top: none; border-right: none; border-bottom: none; word-break: break-word; word-wrap: break-word;">
              "${response}"
            </div>`;
          });

          htmlContent += `<table class="card card-openended" style="width: 100%; border-collapse: collapse; margin: 24px 0; background-color: #f0fdf4; border: 1px solid #6ee7b7; border-left: 6px solid #10b981; border-radius: 8px;">
            <tr>
              <td style="padding: 20px; border: none; text-align: left; vertical-align: top;">
                <h3 class="card-title" style="font-weight: 800; font-size: 15px; margin: 0 0 4px 0; color: #0f172a; text-align: center;">💬 OPEN ENDED RESULTS</h3>
                <p class="card-meta" style="font-size: 11px; color: #64748b; margin: 0 0 16px 0; text-align: center;">Triggered on ${dateStr} at ${timeStr}${slideStr}</p>
                <h4 class="card-subtitle" style="font-size: 13px; font-weight: 600; color: #334155; margin: 0 0 12px 0; text-align: center;">Question: "${q.prompt}"</h4>
                <div style="margin-top: 12px; margin-bottom: 12px;">
                  ${responsesHtml || '<p style="font-size: 13px; color: #64748b; font-style: italic; text-align: center;">No responses recorded</p>'}
                </div>
                <p style="margin-top: 12px; margin-bottom: 0; font-size: 12px; font-weight: bold; color: #475569; text-align: center;">Total Responses: ${totalResponses}</p>
              </td>
            </tr>
          </table>`;
        }
      }
    });

    if (isTableOpen) {
      htmlContent += `</tbody></table>`;
    }

    const html = header + htmlContent + footer;
    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chat-log.doc';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleDisableAttendance = async () => {
    if (!presentation?.id || !canModerate) {
      console.warn('ChatSidebar - Cannot toggle disable attendance:', { hasId: !!presentation?.id, canModerate });
      return;
    }
    const newValue = !presentation.disableAttendance;
    console.log('ChatSidebar - Toggling disable attendance to:', newValue);
    try {
      await updateDoc(doc(db, 'presentations', presentation.id), {
        disableAttendance: newValue
      });
    } catch (error) {
      console.error('ChatSidebar - Error toggling disable attendance:', error);
      handleFirestoreError(error, OperationType.UPDATE, `presentations/${presentation.id}`);
    }
  };

  const handleToggleHideComments = async () => {
    if (!presentation?.id || !canModerate) {
      console.warn('ChatSidebar - Cannot toggle hide comments:', { hasId: !!presentation?.id, canModerate });
      return;
    }
    const newValue = !presentation.hideComments;
    console.log('ChatSidebar - Toggling hide comments to:', newValue);
    try {
      await updateDoc(doc(db, 'presentations', presentation.id), {
        hideComments: newValue
      });
    } catch (error) {
      console.error('ChatSidebar - Error toggling hide comments:', error);
      handleFirestoreError(error, OperationType.UPDATE, `presentations/${presentation.id}`);
    }
  };

  const handleToggleRestrictToDomain = async () => {
    if (!presentation?.id || !canModerate) {
      console.warn('ChatSidebar - Cannot toggle restrictToDomain:', { hasId: !!presentation?.id, canModerate });
      return;
    }
    const currentValue = presentation.restrictToDomain !== false;
    const newValue = !currentValue;
    console.log('ChatSidebar - Toggling restrictToDomain to:', newValue);
    try {
      await updateDoc(doc(db, 'presentations', presentation.id), {
        restrictToDomain: newValue
      });
    } catch (error) {
      console.error('ChatSidebar - Error toggling restrictToDomain:', error);
      handleFirestoreError(error, OperationType.UPDATE, `presentations/${presentation.id}`);
    }
  };

  const handleCreateWordCloud = async (customPrompt?: string) => {
    const promptToUse = customPrompt || wordCloudPrompt.trim();
    if (!presentation?.id || !canModerate || !promptToUse) return;
    try {
      await addDoc(collection(db, 'wordClouds'), {
        presentationId: presentation.id,
        prompt: promptToUse,
        words: {},
        participants: {},
        createdAt: serverTimestamp(),
        active: false,
        started: false,
        showResults: false,
        slide: currentSlide !== null ? currentSlide : (presentation.currentSlide || 0)
      });
      setShowWordCloudModal(false);
      setWordCloudPrompt('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'wordClouds');
    }
  };

  const handleStartWordCloud = async (cloudId: string, duration: number) => {
    if (!canModerate) return;
    try {
      const expiresAt = new Date(Date.now() + duration * 1000);
      await updateDoc(doc(db, 'wordClouds', cloudId), {
        active: true,
        started: true,
        duration: duration,
        expiresAt: Timestamp.fromDate(expiresAt)
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wordClouds/${cloudId}`);
    }
  };

  const handleAdjustWordCloudDuration = async (cloudId: string, newDuration: number) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'wordClouds', cloudId), {
        duration: newDuration
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wordClouds/${cloudId}`);
    }
  };

  const handleWordCloudSubmit = async (cloudId: string, word: string) => {
    if (!user) return;
    const cloud = wordClouds.find(c => c.id === cloudId);
    if (!cloud || !cloud.active || (cloud.participants && cloud.participants[user.uid])) return;

    try {
      const cloudRef = doc(db, 'wordClouds', cloudId);
      await updateDoc(cloudRef, {
        [`words.${word}`]: increment(1),
        [`participants.${user.uid}`]: true
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wordClouds/${cloudId}`);
    }
  };

  const handleToggleWordCloudResults = async (cloudId: string, currentShow: boolean) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'wordClouds', cloudId), { showResults: !currentShow });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wordClouds/${cloudId}`);
    }
  };

  const handleCloseWordCloud = async (cloudId: string) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'wordClouds', cloudId), { active: false, showResults: true, closedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `wordClouds/${cloudId}`);
    }
  };

  const handleDeleteWordCloud = async (cloudId: string) => {
    if (!canModerate) return;
    try {
      await deleteDoc(doc(db, 'wordClouds', cloudId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `wordClouds/${cloudId}`);
    }
  };

  const handleStartOpenEndedQuestion = async (id: string, duration: number, attachSlide: boolean = false) => {
    if (!canModerate) return;
    setIsLaunchingInteraction(true);
    try {
      let fileUrl: string | undefined = undefined;
      if (attachSlide) {
        fileUrl = await captureAndUploadSlide();
      }

      const expiresAt = new Date(Date.now() + duration * 1000);
      const updateData: any = { 
        active: true, 
        started: true,
        expiresAt: Timestamp.fromDate(expiresAt)
      };
      if (fileUrl) {
        updateData.fileUrl = fileUrl;
        updateData.slide = currentSlide !== null ? currentSlide : (presentation?.currentSlide || 0);
      }
      await updateDoc(doc(db, 'openEndedQuestions', id), updateData);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `openEndedQuestions/${id}`);
    } finally {
      setIsLaunchingInteraction(false);
    }
  };

  const handleCloseOpenEndedQuestion = async (id: string) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'openEndedQuestions', id), { active: false, showResults: true, closedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `openEndedQuestions/${id}`);
    }
  };

  const handleDeleteOpenEndedQuestion = async (id: string) => {
    if (!canModerate) return;
    try {
      await deleteDoc(doc(db, 'openEndedQuestions', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `openEndedQuestions/${id}`);
    }
  };

  const handleOpenEndedQuestionSubmit = async (id: string, response: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'openEndedQuestions', id), {
        [`responses.${user.uid}`]: response
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `openEndedQuestions/${id}`);
    }
  };

  const handleAdjustOpenEndedDuration = async (id: string, newDuration: number) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'openEndedQuestions', id), { duration: newDuration });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `openEndedQuestions/${id}`);
    }
  };

  const handleToggleOpenEndedResults = async (questionId: string, currentShow: boolean) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'openEndedQuestions', questionId), { showResults: !currentShow });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `openEndedQuestions/${questionId}`);
    }
  };


  const handleCreatePoll = async () => {
    if (!presentation?.id || !canModerate) return;
    setIsLaunchingInteraction(true);
    try {
      await addDoc(collection(db, 'polls'), {
        presentationId: presentation.id,
        options: ['A', 'B', 'C', 'D'],
        votes: { 'A': 0, 'B': 0, 'C': 0, 'D': 0 },
        voters: {},
        createdAt: serverTimestamp(),
        duration: pollDuration,
        active: false,
        started: false,
        showResults: false,
        slide: currentSlide !== null ? currentSlide : (presentation.currentSlide || 0)
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'polls');
    } finally {
      setIsLaunchingInteraction(false);
    }
  };

  const handleStartPoll = async (pollId: string, duration: number, attachSlide: boolean = false) => {
    if (!canModerate) return;
    setIsLaunchingInteraction(true);
    try {
      let fileUrl: string | undefined = undefined;
      if (attachSlide) {
        fileUrl = await captureAndUploadSlide();
      }

      const expiresAt = new Date(Date.now() + duration * 1000);
      const updateData: any = {
        active: true,
        started: true,
        expiresAt: Timestamp.fromDate(expiresAt)
      };
      if (fileUrl) {
        updateData.fileUrl = fileUrl;
        updateData.slide = currentSlide !== null ? currentSlide : (presentation?.currentSlide || 0);
      }
      await updateDoc(doc(db, 'polls', pollId), updateData);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    } finally {
      setIsLaunchingInteraction(false);
    }
  };

  const handleAdjustPollDuration = async (pollId: string, newDuration: number) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'polls', pollId), {
        duration: newDuration
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleAdjustPollOptions = async (pollId: string, newOptions: string[]) => {
    if (!canModerate || newOptions.length < 1) return;
    try {
      const newVotes: Record<string, number> = {};
      newOptions.forEach(opt => {
        newVotes[opt] = 0;
      });
      await updateDoc(doc(db, 'polls', pollId), {
        options: newOptions,
        votes: newVotes
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleVote = async (pollId: string, option: string) => {
    if (!user) return;
    const poll = polls.find(p => p.id === pollId);
    if (!poll || !poll.active || (poll.voters && poll.voters[user.uid])) return;

    try {
      const pollRef = doc(db, 'polls', pollId);
      await updateDoc(pollRef, {
        [`votes.${option}`]: increment(1),
        [`voters.${user.uid}`]: option
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleMarkCorrect = async (pollId: string, option: string) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'polls', pollId), {
        correctAnswer: option
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleToggleResults = async (pollId: string, currentShow: boolean) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'polls', pollId), { showResults: !currentShow });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleClosePoll = async (pollId: string) => {
    if (!canModerate) return;
    try {
      await updateDoc(doc(db, 'polls', pollId), { active: false, showResults: true, closedAt: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `polls/${pollId}`);
    }
  };

  const handleDeletePoll = async (pollId: string) => {
    if (!canModerate) return;
    try {
      await deleteDoc(doc(db, 'polls', pollId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `polls/${pollId}`);
    }
  };

  if (presentation?.isEnded) {
    return (
      <div className={cn(
        "flex flex-col items-center justify-center h-full w-full p-6",
        isDarkChat ? "bg-slate-950 text-white" : "bg-[#FFFFFF] text-slate-900"
      )}>
        <div className={cn(
          "w-full max-w-md border rounded-3xl p-8 shadow-2xl text-center flex flex-col items-center animate-in fade-in zoom-in-95 duration-300",
          isDarkChat ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"
        )}>
          <div className="w-16 h-16 bg-osu-orange/10 text-osu-orange rounded-full flex items-center justify-center mb-6 border border-osu-orange/20 animate-pulse">
            <PresentationIcon className="w-8 h-8" />
          </div>
          <h2 className={cn("text-2xl font-black mb-2", isDarkChat ? "text-white" : "text-slate-900")}>Session Ended</h2>
          <p className={cn("text-sm leading-relaxed mb-6", isDarkChat ? "text-slate-400" : "text-slate-500")}>
            The presenter has ended this session. Thank you for participating!
          </p>
        </div>
      </div>
    );
  }

  if (isChatOnly && !isProjector && user?.isAnonymous && !hasJoined) {
    return (
      <div className={cn(
        "flex flex-col items-center justify-center h-full w-full p-4 md:p-6 relative overflow-y-auto",
        isDarkChat ? "bg-slate-950 text-white" : "bg-[#FFFFFF] text-slate-900"
      )}>
        {/* OSU Logo Watermark */}
        {internalLogoUrl !== null && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-5 z-0">
            <img 
              src={internalLogoUrl || "https://a.espncdn.com/i/teamlogos/ncaa/500/197.png"} 
              alt="Logo Watermark" 
              className="w-1/2 object-contain animate-pulse duration-[8000ms]" 
              referrerPolicy="no-referrer" 
            />
          </div>
        )}

        <div className={cn(
          "w-full border rounded-3xl p-5 md:p-8 shadow-2xl z-10 animate-in fade-in zoom-in-95 duration-300 relative max-w-2xl lg:max-w-3xl",
          isDarkChat ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200 shadow-slate-200/80"
        )}>
          <form onSubmit={handleJoin} className="space-y-6">
            
            {/* If we need manual attendance check, show responsive 2-column grid */}
            {isAttendanceActive && !urlToken ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
                
                {/* Left Column: Information and Inputs */}
                <div className="space-y-5 flex flex-col justify-between h-full">
                  <div>
                    <h2 className={cn("text-2xl md:text-3xl font-black tracking-tight", isDarkChat ? "text-white" : "text-slate-900")}>Join & Check-In</h2>
                    <p className={cn("text-xs md:text-sm mt-2 leading-relaxed", isDarkChat ? "text-slate-400" : "text-slate-500")}>
                      Enter your name, email, and select the matching screen icon to register attendance and join the chat.
                    </p>
                  </div>

                  {joinError && (
                    <div className={cn(
                      "p-4 border rounded-2xl flex gap-3 text-xs items-start",
                      isDarkChat ? "bg-red-950/30 border-red-500/20 text-red-300" : "bg-red-50 border-red-200 text-red-700"
                    )}>
                      <AlertCircle className="w-4.5 h-4.5 flex-shrink-0 mt-0.5 text-red-500" />
                      <p className="leading-relaxed">{joinError}</p>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <label className={cn("block text-xs font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>Full Name</label>
                      <input
                        type="text"
                        placeholder="John Doe"
                        value={joinNameInput}
                        onChange={(e) => setJoinNameInput(e.target.value)}
                        required
                        className={cn(
                          "w-full h-11 border rounded-xl px-4 text-sm focus:outline-none focus:border-osu-orange focus:ring-1 focus:ring-osu-orange transition-colors",
                          isDarkChat
                            ? "bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-600"
                            : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                        )}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className={cn("block text-xs font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>Email Address</label>
                      <input
                        type="email"
                        placeholder="john.doe@example.com"
                        value={joinEmailInput}
                        onChange={(e) => setJoinEmailInput(e.target.value)}
                        required
                        className={cn(
                          "w-full h-11 border rounded-xl px-4 text-sm focus:outline-none focus:border-osu-orange focus:ring-1 focus:ring-osu-orange transition-colors",
                          isDarkChat
                            ? "bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-600"
                            : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                        )}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isValidatingToken || !joinNameInput.trim() || !joinEmailInput.trim() || !selectedIcon}
                    className={cn(
                      "w-full h-12 bg-osu-orange hover:bg-[#c03900] disabled:cursor-not-allowed text-white font-black uppercase tracking-widest rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-orange-500/10 flex items-center justify-center gap-2 mt-4",
                      isDarkChat ? "disabled:bg-slate-800 disabled:text-slate-600" : "disabled:bg-slate-200 disabled:text-slate-400"
                    )}
                  >
                    {isValidatingToken ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        <span>Checking In...</span>
                      </>
                    ) : (
                      <span>Join Chat & Check-In</span>
                    )}
                  </button>
                </div>

                {/* Right Column: Icon Grid and Countdown Timer */}
                <div className={cn(
                  "border rounded-2xl p-5 space-y-4",
                  isDarkChat ? "bg-slate-950/40 border-slate-800/60" : "bg-slate-50 border-slate-200"
                )}>
                  <div className="flex justify-between items-center">
                    <label className={cn("block text-xs font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>
                      Verify Screen Icon
                    </label>
                    {iconTimeLeft !== null && (
                      <div className={cn(
                        "flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-black tracking-wider uppercase transition-colors",
                        iconTimeLeft <= 3 
                          ? "bg-red-500/10 text-red-500 border-red-500/20 animate-pulse" 
                          : "bg-osu-orange/10 text-osu-orange border-osu-orange/20"
                      )}>
                        <Timer className="w-3.5 h-3.5" />
                        <span>Icon: {Math.ceil(iconTimeLeft)}</span>
                      </div>
                    )}
                  </div>
                  
                  <p className="text-xs text-slate-500 leading-normal">
                    Select the medical icon shown on the presenter's screen to verify attendance:
                  </p>

                  {/* Premium Progress Bar */}
                  {iconTimeLeft !== null && (
                    <div className={cn(
                      "w-full h-1.5 rounded-full overflow-hidden relative border",
                      isDarkChat ? "bg-slate-950 border-slate-900/50" : "bg-slate-200 border-slate-300/50"
                    )}>
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-100 ease-linear",
                          iconTimeLeft <= 3 ? "bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]" : "bg-osu-orange"
                        )}
                        style={{ width: `${(iconTimeLeft / 10) * 100}%` }}
                      />
                    </div>
                  )}

                  {/* Icon grid 4 columns wide, 5 columns deep (4x5) with overflow-hidden and no scrollbar */}
                  <div className={cn(
                    "grid grid-cols-4 gap-2.5 p-3 border rounded-xl overflow-hidden shadow-inner",
                    isDarkChat ? "bg-slate-950 border-slate-800" : "bg-white border-slate-200"
                  )}>
                    {iconGrid.map((iconName, idx) => {
                      const isSelected = selectedIcon === iconName;
                      return (
                        <button
                          key={`${iconName}-${idx}`}
                          type="button"
                          onClick={() => setSelectedIcon(iconName)}
                          className={cn(
                            "h-12 rounded-lg flex items-center justify-center transition-all duration-200 border cursor-pointer",
                            isSelected
                              ? "bg-osu-orange/20 border-osu-orange text-osu-orange shadow-[0_0_8px_rgba(235,93,0,0.4)] scale-95 font-bold"
                              : isDarkChat
                                ? "bg-slate-900/60 border-slate-800/80 text-slate-400 hover:text-white hover:border-slate-700 hover:bg-slate-900"
                                : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300 hover:bg-slate-100"
                          )}
                          title={iconName}
                        >
                          <MedicalIcon name={iconName} className="w-6 h-6" />
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>
            ) : (
              /* If no manual attendance or scanning QR code, show centered single column form */
              <div className="max-w-md mx-auto space-y-6">
                <div className="text-center">
                  <h2 className={cn("text-2xl font-black tracking-tight", isDarkChat ? "text-white" : "text-slate-900")}>
                    {urlToken ? "Register Attendance" : "Join the Discussion"}
                  </h2>
                  <p className={cn("text-sm mt-2 leading-relaxed", isDarkChat ? "text-slate-400" : "text-slate-500")}>
                    {urlToken 
                      ? "Enter your name and email to register attendance and join the chat." 
                      : "Enter your name and email to join the discussion."}
                  </p>
                  
                  {urlToken && tokenTimeLeft !== null && isTokenValid && (
                    <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 bg-osu-orange/10 border border-osu-orange/20 rounded-xl text-xs font-black text-osu-orange animate-pulse">
                      <Timer className="w-3.5 h-3.5" />
                      <span>Time left to check-in: {tokenTimeLeft}</span>
                    </div>
                  )}
                </div>

                {joinError && (
                  <div className={cn(
                    "p-4 border rounded-2xl flex gap-3 text-xs items-start",
                    isDarkChat ? "bg-red-950/30 border-red-500/20 text-red-300" : "bg-red-50 border-red-200 text-red-700"
                  )}>
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-500" />
                    <p className="leading-relaxed">{joinError}</p>
                  </div>
                )}

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label className={cn("block text-xs font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>
                      Full Name
                    </label>
                    <input
                      type="text"
                      placeholder="John Doe"
                      value={joinNameInput}
                      onChange={(e) => setJoinNameInput(e.target.value)}
                      required
                      className={cn(
                        "w-full h-11 border rounded-xl px-4 text-sm focus:outline-none focus:border-osu-orange focus:ring-1 focus:ring-osu-orange transition-colors",
                        isDarkChat
                          ? "bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-600"
                          : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                      )}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className={cn("block text-xs font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>
                      Email Address
                    </label>
                    <input
                      type="email"
                      placeholder="john.doe@example.com"
                      value={joinEmailInput}
                      onChange={(e) => setJoinEmailInput(e.target.value)}
                      required
                      className={cn(
                        "w-full h-11 border rounded-xl px-4 text-sm focus:outline-none focus:border-osu-orange focus:ring-1 focus:ring-osu-orange transition-colors",
                        isDarkChat
                          ? "bg-slate-950 border-slate-800 text-slate-100 placeholder-slate-600"
                          : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                      )}
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isValidatingToken || !joinNameInput.trim() || !joinEmailInput.trim()}
                  className={cn(
                    "w-full h-12 bg-osu-orange hover:bg-[#c03900] disabled:cursor-not-allowed text-white font-black uppercase tracking-widest rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-orange-500/10 flex items-center justify-center gap-2",
                    isDarkChat ? "disabled:bg-slate-800 disabled:text-slate-600" : "disabled:bg-slate-200 disabled:text-slate-400"
                  )}
                >
                  {isValidatingToken ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>Checking In...</span>
                    </>
                  ) : (
                    <span>{urlToken ? "Register & Join Chat" : "Join Chat"}</span>
                  )}
                </button>
              </div>
            )}

          </form>
        </div>
      </div>
    );
  }

  return (
    <div ref={sidebarContainerRef} className={cn(
      "flex flex-col h-full max-h-full overflow-hidden relative",
      isDarkChat ? "bg-[#111827] text-slate-100" : "bg-[#FFFFFF] text-slate-900"
    )}>
      {/* Clear Chat Confirmation Modal */}
      {showClearConfirm && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Clear Chat?</h3>
            <p className="text-sm text-slate-600 mb-6">
              This will permanently delete all messages in this presentation session. This action cannot be undone.
            </p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleClearChat}
                className="px-4 py-2 text-sm font-bold text-white bg-red-500 hover:bg-red-600 rounded-lg transition-colors"
              >
                Clear All Messages
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Join Code Bar - Presenter & Projector Modes */}
      {(isProjector || (!isChatOnly && isJoinHeaderVisible)) && (
        <div className="bg-slate-900 text-white px-3 py-2.5 border-b border-slate-800 shrink-0 select-none">
          <div className="flex items-center justify-between min-w-0 gap-2">
            {/* Left Section: Join PIN Code */}
            <div className="flex flex-col min-w-0 justify-center gap-0.5 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="w-2 h-2 rounded-full bg-osu-orange animate-pulse shrink-0" />
                <span className={cn(
                  "font-black text-osu-orange uppercase tracking-wider whitespace-nowrap",
                  isProjector ? "text-[11px]" : "text-[10px]"
                )}>
                  JOIN CODE:
                </span>
              </div>
              
              {presentation?.pinCode && (
                <div className="flex items-center mt-0.5">
                  <span className={cn(
                    "font-mono font-black tracking-wider text-osu-orange bg-osu-orange/10 border border-osu-orange/20 rounded-xl leading-none select-all shadow-sm whitespace-nowrap",
                    isProjector 
                      ? "text-2xl sm:text-3xl px-3 py-1.5" 
                      : "text-base sm:text-lg px-2 py-0.5"
                  )}>
                    {presentation.pinCode.replace(/(\d{3})(\d{3})/, '$1 $2')}
                  </span>
                </div>
              )}
            </div>

            {/* Middle Section: Bigger Rotating Dynamic Icon Badge */}
            {!isProjector && isAttendanceActive && (
              <div className="flex flex-col items-center bg-slate-950 px-2 py-1 rounded-xl border border-slate-800 shadow-inner shrink-0" title="Screen Verification Icon">
                <span className="text-[8px] font-black text-slate-400 uppercase tracking-widest leading-none mb-0.5">ICON</span>
                <div className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center bg-slate-900/60 rounded-lg border border-slate-800/40">
                  {presentation?.currentIcon ? (
                    <MedicalIcon name={presentation.currentIcon} className="w-6 h-6 sm:w-6.5 sm:h-6.5 text-osu-orange" />
                  ) : (
                    <span className="text-slate-600 text-[10px] font-bold">---</span>
                  )}
                </div>
              </div>
            )}

            {/* Right Section: Clickable QR Code Thumbnail (Presenter view) OR Rotating Icon Badge (Projector view, only when attendance is active) */}
            {isProjector ? (
              /* On Projector: Rotating Icon Badge if attendance is activated, otherwise nothing */
              isAttendanceActive ? (
                <div className="flex flex-col items-center bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 shadow-inner shrink-0 animate-in zoom-in-95 duration-200" title="Screen Verification Icon">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none mb-1">ICON</span>
                  <div className="w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center bg-slate-900/60 rounded-lg border border-slate-800/40">
                    {presentation?.currentIcon ? (
                      <MedicalIcon name={presentation.currentIcon} className="w-10 h-10 sm:w-11 sm:h-11 text-osu-orange" />
                    ) : (
                      <span className="text-slate-600 text-xs font-bold">---</span>
                    )}
                  </div>
                </div>
              ) : null
            ) : (
              /* On Presenter: Clickable QR Code Thumbnail & Hide Button */
              <div className="flex items-center gap-2 shrink-0">
                <div 
                  onClick={() => setIsQRExpanded(!isQRExpanded)}
                  className="bg-white p-1 rounded-xl border border-slate-800 shadow-sm flex flex-col items-center justify-center cursor-pointer hover:border-osu-orange hover:shadow-md transition-all group/qr shrink-0"
                  title={isQRExpanded ? "Click to minimize QR code" : "Click to expand QR code"}
                >
                  <QRCodeSVG 
                    value={dynamicChatUrl} 
                    size={66}
                    level="M"
                    includeMargin={false}
                    imageSettings={{
                      src: internalLogoUrl || "https://a.espncdn.com/i/teamlogos/ncaa/500/197.png",
                      x: undefined,
                      y: undefined,
                      height: 16,
                      width: 16,
                      excavate: true,
                    }}
                  />
                </div>
                {canModerate && (
                  <button
                    onClick={() => setIsJoinHeaderVisible(false)}
                    className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white transition-colors border border-slate-700/50"
                    title="Hide Join Code & QR code (opens more room for chat)"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Chat Header */}
      {isProjector ? (
        isAttendanceActive ? (
          <div className="px-3 py-2 bg-osu-black text-white flex items-center justify-center shrink-0 select-none border-b border-slate-800/20">
            <div className="px-2.5 py-1 rounded-lg bg-green-500/10 border border-green-500/20 text-green-400 text-[10px] sm:text-[11px] font-bold flex items-center gap-1.5 shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse shrink-0" />
              <span>Attendance Tracking On</span>
            </div>
          </div>
        ) : null
      ) : (
        <div className={cn(
          "flex flex-col gap-2 min-w-0 shrink-0",
          isChatOnly
            ? isDarkChat
              ? "px-3 py-2.5 bg-slate-900 border-b border-slate-800 text-white"
              : "px-3 py-2.5 bg-slate-50 border-b border-slate-200 text-slate-900"
            : "px-3.5 py-3 bg-osu-black text-white border-b border-slate-800/80"
        )}>
          <div className="flex items-center justify-between min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <MessageSquare className="text-osu-orange flex-shrink-0 w-4 h-4" />
              <div className="flex flex-col min-w-0">
                <h2 className={cn(
                  "uppercase font-bold tracking-tight text-xs sm:text-sm leading-tight",
                  isChatOnly && !isDarkChat ? "text-slate-900" : "text-white"
                )}>
                  ActiveDeck Chat
                </h2>
              </div>
            </div>

            {isChatOnly && onCollapseChat && (
              <button
                onClick={onCollapseChat}
                className={cn(
                  "p-1.5 rounded-lg transition-colors border cursor-pointer flex items-center gap-1 text-[10px] font-bold",
                  isDarkChat
                    ? "bg-slate-800/80 hover:bg-slate-800 text-slate-400 hover:text-white border-slate-700/60"
                    : "bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border-slate-200 shadow-sm"
                )}
                title="Collapse chat sidebar into a thin rail"
              >
                {chatLayoutDirection === 'left' ? (
                  <ChevronsLeft className="w-3.5 h-3.5" />
                ) : (
                  <ChevronsRight className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          {canModerate && (
            <div className="flex flex-col gap-1.5 w-full">
              {/* Row 1: Join info, Attendance, and Domain Restrict */}
              <div className="flex items-center gap-1.5 w-full flex-wrap">
                <button 
                  onClick={() => setIsJoinHeaderVisible(!isJoinHeaderVisible)}
                  className={cn(
                    "px-2 py-1 rounded transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer",
                    !isJoinHeaderVisible 
                      ? "text-osu-orange bg-osu-orange/10 border border-osu-orange/30" 
                      : "text-slate-400 hover:bg-slate-800 hover:text-white border border-transparent"
                  )}
                  title={isJoinHeaderVisible ? "Hide Join Code & QR Code" : "Show Join Code & QR Code"}
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span className="inline">{isJoinHeaderVisible ? "Hide QR" : "Show Join Info"}</span>
                </button>
                {showAttendance && (
                  <button 
                    onClick={handleToggleDisableAttendance}
                    className={cn(
                      "px-2 py-1 rounded transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer",
                      presentation?.disableAttendance 
                        ? "text-red-400 hover:bg-slate-800 hover:text-red-300" 
                        : "text-green-400 hover:bg-slate-800 hover:text-green-300"
                    )}
                    title={presentation?.disableAttendance ? "Attendance Disabled (QR displays static join link)" : "Attendance Enabled (QR rotates dynamic tokens)"}
                  >
                    {presentation?.disableAttendance ? <ToggleRight className="w-4 h-4 text-red-400 shrink-0" /> : <ToggleLeft className="w-4 h-4 text-green-400 shrink-0" />}
                    <span className="inline">
                      {presentation?.disableAttendance ? "Attendance Off" : "Attendance On"}
                    </span>
                  </button>
                )}
                <button 
                  onClick={handleToggleRestrictToDomain}
                  className={cn(
                    "px-2 py-1 rounded transition-colors flex items-center gap-1.5 text-xs font-medium cursor-pointer",
                    presentation?.restrictToDomain === false 
                      ? "text-yellow-400 hover:bg-slate-800 hover:text-yellow-300" 
                      : "text-red-400 hover:bg-slate-800 hover:text-red-300"
                  )}
                  title={presentation?.restrictToDomain === false ? "Anyone can join (Domain restriction disabled)" : "Only verified emails can join (Domain restriction active)"}
                >
                  {presentation?.restrictToDomain === false ? <Unlock className="w-4 h-4 text-yellow-400 shrink-0" /> : <Lock className="w-4 h-4 text-red-400 shrink-0" />}
                  <span className="inline">
                    {presentation?.restrictToDomain === false ? "Open Join" : "Domain Restrict"}
                  </span>
                </button>
              </div>

              {/* Row 2: Icon controls (Hide comments, Download Word, Clear Chat) */}
              <div className="flex items-center gap-1 w-full">
                <button 
                  onClick={handleToggleHideComments}
                  className={cn(
                    "p-1.5 hover:bg-slate-800 rounded transition-colors cursor-pointer",
                    presentation?.hideComments 
                      ? "text-red-500 hover:text-red-400" 
                      : "text-slate-400 hover:text-white"
                  )}
                  title={presentation?.hideComments ? "Comments Hidden from Audience" : "Comments Visible to Audience"}
                >
                  {presentation?.hideComments ? <MessageSquareOff className="w-4 h-4 shrink-0" /> : <MessageSquare className="w-4 h-4 shrink-0" />}
                </button>
                <button 
                  onClick={handleDownloadWord}
                  className="p-1.5 hover:bg-slate-800 rounded transition-colors text-slate-400 hover:text-white cursor-pointer"
                  title="Download as Word"
                >
                  <Download className="w-4 h-4 shrink-0" />
                </button>
                <button 
                  onClick={() => setShowClearConfirm(true)}
                  className="p-1.5 hover:bg-red-900/50 rounded transition-colors text-slate-400 hover:text-red-400 cursor-pointer"
                  title="Clear Chat"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Attendance Status Banner for Student/Audience view */}
      {isChatOnly && showAttendanceBanner && showAttendance && (urlToken || attendanceStatus === 'success' || attendanceStatus === 'error') && (
        <div className={cn(
          "px-4 py-2 border-b text-xs flex items-start gap-2.5 transition-all duration-300 animate-in slide-in-from-top z-40",
          attendanceStatus === 'success' && (isDarkChat ? "bg-green-950/50 text-green-200 border-green-800/60" : "bg-green-50 text-green-800 border-green-200"),
          attendanceStatus === 'expired' && (isDarkChat ? "bg-amber-950/50 text-amber-200 border-amber-800/60" : "bg-amber-50 text-amber-800 border-amber-200"),
          attendanceStatus === 'error' && (isDarkChat ? "bg-red-950/50 text-red-200 border-red-800/60" : "bg-red-50 text-red-800 border-red-200"),
          attendanceStatus === 'none' && isValidatingToken && (isDarkChat ? "bg-slate-800 text-slate-200 border-slate-700" : "bg-slate-50 text-slate-700 border-slate-200")
        )}>
          {attendanceStatus === 'success' && (
            <>
              <CheckCircle2 className={cn("w-4 h-4 shrink-0 mt-0.5", isDarkChat ? "text-green-400" : "text-green-600")} />
              <div className="flex-1 min-w-0 flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="font-bold">Attendance Checked-In!</p>
                  <p className="opacity-80">Checked in as <span className="font-semibold">{guestName || joinNameInput}</span> ({guestEmail || joinEmailInput})</p>
                </div>
                <span className="text-osu-orange font-bold uppercase tracking-wider text-[8px] bg-osu-orange/10 px-2 py-0.5 rounded border border-osu-orange/20 self-center">
                  {urlToken ? 'Secure QR Scan' : 'Screen Icon Match'}
                </span>
              </div>
            </>
          )}
          {attendanceStatus === 'expired' && (
            <>
              <XCircle className={cn("w-4 h-4 shrink-0 mt-0.5", isDarkChat ? "text-amber-400" : "text-amber-600")} />
              <div className="flex-1 min-w-0">
                <p className="font-bold">Attendance QR Expired</p>
                <p className="opacity-80">You're in chat, but checking in failed (45s limit expired). Scan the latest QR code on presenter's screen to check-in.</p>
              </div>
            </>
          )}
          {attendanceStatus === 'error' && (
            <>
              <AlertCircle className={cn("w-4 h-4 shrink-0 mt-0.5", isDarkChat ? "text-red-400" : "text-red-600")} />
              <div className="flex-1 min-w-0">
                <p className="font-bold">Check-In Error</p>
                <p className="opacity-80">Failed to register attendance. Please try scanning again or contact the presenter.</p>
              </div>
            </>
          )}
          {attendanceStatus === 'none' && isValidatingToken && (
            <>
              <Loader2 className="w-4 h-4 text-osu-orange shrink-0 mt-0.5 animate-spin" />
              <div className="flex-1 min-w-0">
                <p className="font-bold">Verifying Attendance Ticket...</p>
              </div>
            </>
          )}
          {attendanceStatus === 'none' && !isValidatingToken && !isTokenValid && (
            <>
              <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-bold">Invalid Attendance Token</p>
                <p className="opacity-80">The scanned token is invalid. Please scan the current code from the presenter's screen.</p>
              </div>
            </>
          )}
          <button 
            onClick={() => setShowAttendanceBanner(false)}
            className="text-slate-400 hover:text-slate-200 font-bold px-1 rounded transition-colors shrink-0"
            title="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Embedded QR Code Section & Session Controls */}
      {(!isChatOnly || isProjector) && (
        (isProjector || (isQRExpanded && isJoinHeaderVisible)) ? (
          /* Expanded Card View */
          <div 
            onClick={isProjector ? undefined : () => setIsQRExpanded(false)}
            style={isProjector ? { height: `${projectorQrHeight}px` } : undefined}
            className={cn(
              "w-full bg-white border-b border-slate-200 flex flex-col items-center justify-center select-none",
              isProjector ? "py-2 px-3 gap-1 cursor-default overflow-hidden shrink-0 border-b-0" : "h-[380px] p-5 gap-3.5 cursor-pointer shrink-0"
            )}
            title={isProjector ? undefined : "Click to minimize QR code"}
          >
            {isProjector && (
              <p className="text-[8.5px] font-black text-slate-500 uppercase tracking-widest leading-none text-center shrink-0 mb-0.5">
                {!isAttendanceActive ? "Scan to Join Chat" : "Scan to Mark Attendance and Join Chat"}
              </p>
            )}

            <div 
              className={cn(
                "w-full bg-white rounded-xl border border-slate-200 shadow-md flex flex-col items-center justify-center animate-in zoom-in-95 duration-300",
                isProjector
                  ? "flex-1 min-h-0 p-1.5 gap-1 overflow-hidden"
                  : "p-2.5 gap-2"
              )}
            >
              <QRCodeSVG 
                value={dynamicChatUrl} 
                size={computedQrSize}
                level="M"
                includeMargin={!isProjector}
                marginSize={isProjector ? 1 : undefined}
                imageSettings={{
                  src: internalLogoUrl || "https://a.espncdn.com/i/teamlogos/ncaa/500/197.png",
                  x: undefined,
                  y: undefined,
                  height: Math.max(14, Math.round(computedQrSize * 0.17)),
                  width: Math.max(14, Math.round(computedQrSize * 0.17)),
                  excavate: true,
                }}
              />
              {/* Progress countdown bar */}
              {isAttendanceActive && (
                <div className="w-full max-w-[240px] h-1.5 bg-slate-100 rounded-full overflow-hidden relative shrink-0">
                  <div 
                    className="h-full bg-osu-orange transition-all duration-100 ease-linear"
                    style={{ 
                      width: `${(
                        (canModerate 
                          ? timeLeft 
                          : (presentation?.iconRotatedAt 
                              ? Math.max(0, 10 - ((Date.now() - presentation.iconRotatedAt) / 1000 % 10)) 
                              : 10)
                        ) / 10
                      ) * 100}%` 
                    }}
                  />
                </div>
              )}
            </div>
            
            {!isProjector && (
              <div className="text-center space-y-1 w-full max-w-[270px]">
                <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-tight">
                  {!isAttendanceActive ? "Scan to Join Chat" : "Scan to Mark Attendance and Join Chat"}
                </p>
                <p className="text-xs font-bold text-slate-700 font-mono select-all truncate">
                  {shortUrl || chatOnlyUrl}
                </p>
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-slate-100 rounded border border-slate-200 text-[10px] font-black text-slate-650 mt-1">
                  <Users className="w-3.5 h-3.5 text-osu-orange" />
                  <span>{participantCount} Joined</span>
                </div>
                <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider mt-2.5 animate-pulse">
                  (Click anywhere to minimize)
                </p>
              </div>
            )}
          </div>
        ) : (
          /* Minimized Horizontal View */
          <div className="p-2 bg-slate-50 border-b border-slate-200 flex flex-col gap-1.5 animate-in slide-in-from-top duration-300">
            <div className="flex flex-col justify-center min-w-0 w-full">
              <div className="flex items-center justify-between mb-0.5">
                <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest truncate mr-1">
                  {canModerate ? "Session Controls" : "Live Session"}
                </p>
                <div className="flex items-center gap-1.5 px-1.5 py-0.5 bg-slate-200/50 rounded-lg text-[10px] font-black text-slate-700 shadow-sm shrink-0">
                  <Users className="w-3.5 h-3.5 text-osu-orange" />
                  <span>{participantCount} Joined</span>
                </div>
              </div>
              
              {canModerate && (
                <div className="flex flex-col gap-1.5 mt-1.5">
                  <div className="flex items-stretch gap-1.5">
                    <button 
                      onClick={handleCreatePoll}
                      disabled={isLaunchingInteraction}
                      className="flex-1 flex items-center justify-center py-2.5 bg-osu-orange disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-lg text-xs font-black uppercase tracking-wider hover:bg-[#c03900] transition-all shadow-sm border-0 cursor-pointer"
                      title="Launch MCQ"
                    >
                      {isLaunchingInteraction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>MCQ</span>}
                    </button>
                    {presentation?.showSlidePreview !== false && (
                      <>
                        <button 
                          onClick={() => handleCreateWordCloud('Word Cloud')}
                          disabled={isLaunchingInteraction}
                          className="flex-1 flex items-center justify-center py-2.5 bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-lg text-xs font-black uppercase tracking-wider hover:bg-blue-600 transition-all shadow-sm border-0 cursor-pointer"
                        >
                          <span>Cloud</span>
                        </button>
                        <button                
                          onClick={() => handleCreateOpenEndedQuestion('Open question')}
                          disabled={isLaunchingInteraction}
                          className="flex-1 flex items-center justify-center py-2.5 bg-green-500 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-lg text-xs font-black uppercase tracking-wider hover:bg-green-600 transition-all shadow-sm border-0 cursor-pointer"
                          title="Launch Open question"
                        >                
                          {isLaunchingInteraction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Open ?</span>}
                        </button>
                      </>
                    )}
                  </div>
                  <button 
                    onClick={() => setIsAllCollapsed(!isAllCollapsed)}
                    className={cn(
                      "w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all border shadow-sm cursor-pointer",
                      isAllCollapsed 
                        ? "bg-slate-800 text-osu-orange border-slate-700" 
                        : "bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200"
                    )}
                  >
                    {isAllCollapsed ? <ChevronDown className="w-3 h-3 animate-bounce" /> : <ChevronUp className="w-3 h-3" />}
                    <span>{isAllCollapsed ? "Expand All Content" : "Collapse All Content"}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )
      )}

      {/* Horizontal Divider Adjuster between QR code and Chat (Projector Mode) */}
      {isProjector && (
        <div
          onMouseDown={handleMouseDownQrSplit}
          onTouchStart={handleTouchStartQrSplit}
          onDoubleClick={handleDoubleClickQrSplit}
          className="h-3 w-full cursor-row-resize flex items-center justify-center flex-shrink-0 group/qr-splitter select-none bg-slate-100 hover:bg-slate-200 active:bg-slate-300 transition-colors border-y border-slate-200 z-30"
          title="Drag to resize QR code (double-click to reset)"
        >
          <div className="h-[3px] w-12 bg-slate-400 group-hover/qr-splitter:bg-osu-orange group-active/qr-splitter:bg-osu-orange rounded-full transition-all duration-200" />
        </div>
      )}

      {/* Messages Area Wrapper */}
      <div className={cn(
        "flex-1 flex flex-col relative overflow-hidden",
        isDarkChat ? "bg-[#111827]" : "bg-white"
      )}>
        {/* OSU Logo Watermark & Faded App Label */}
        {internalLogoUrl !== null && (
          isProjector ? (
            /* Centered on the projector display */
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none opacity-10 z-0 gap-3">
              <img 
                src={internalLogoUrl || "https://a.espncdn.com/i/teamlogos/ncaa/500/197.png"} 
                alt="Logo Watermark" 
                className="w-3/4 object-contain max-h-[160px]" 
                referrerPolicy="no-referrer" 
              />
              <span className="text-xl md:text-2xl font-black uppercase tracking-[0.2em] text-slate-800 select-none text-center">
                ActiveDeck Chat
              </span>
            </div>
          ) : (
            /* Higher up on the presenter/student display */
            <div className={cn(
              "absolute inset-x-0 top-20 flex flex-col items-center justify-start pointer-events-none z-0 gap-3",
              isDarkChat ? "opacity-[0.04]" : "opacity-10"
            )}>
              <img 
                src={internalLogoUrl || "https://a.espncdn.com/i/teamlogos/ncaa/500/197.png"} 
                alt="Logo Watermark" 
                className="w-3/4 object-contain max-h-[160px]" 
                referrerPolicy="no-referrer" 
              />
              <span className={cn(
                "text-xl md:text-2xl font-black uppercase tracking-[0.2em] select-none text-center",
                isDarkChat ? "text-slate-200" : "text-slate-800"
              )}>
                ActiveDeck Chat
              </span>
            </div>
          )
        )}

        {/* Sticky Pinned Messages Banner */}
        {pinnedMessages.length > 0 && !presentation?.hideComments && (
          <div className={cn(
            "border-b p-2.5 space-y-2 shrink-0 z-20 shadow-sm relative max-h-[350px] overflow-y-auto",
            isDarkChat ? "bg-slate-900/95 border-slate-800" : "bg-slate-100/90 border-slate-200"
          )}>
            <div className="flex items-center gap-1.5 px-1 mb-1">
              <Pin className={cn("w-3 h-3 fill-current rotate-45", isDarkChat ? "text-amber-400" : "text-amber-600")} />
              <span className={cn("text-[9px] font-black uppercase tracking-wider", isDarkChat ? "text-slate-300" : "text-slate-600")}>Pinned Messages</span>
            </div>
            {pinnedMessages.map((msg) => (
              <MessageCard
                key={`pinned-${msg.id}`}
                msg={msg}
                user={user}
                canModerate={canModerateChat}
                onLike={handleLikeMessage}
                onDelete={handleDeleteMessage}
                onTogglePin={handleTogglePinMessage}
                initialCollapsed={isAllCollapsed}
                isInitiallyNew={false}
                isPresenter={msg.isPresenterPost !== undefined ? msg.isPresenterPost : msg.userId === presentation?.presenterId}
                isUnread={isProjector ? false : !readMessageIds[msg.id]}
                isDark={isDarkChat}
                onFocus={(msg) => {
                  setReadMessageIds(prev => ({ ...prev, [msg.id]: true }));
                  const isAlreadyFocused = focusedMessage?.id === msg.id;
                  if (isAlreadyFocused) {
                    setCollapsedMessageIds(prev => ({ ...prev, [msg.id]: true }));
                    setFocusedMessage(null);
                  } else {
                    setCollapsedMessageIds(prev => ({ ...prev, [msg.id]: false }));
                    setFocusedMessage(msg);
                  }
                }}
                forceCollapsed={collapsedMessageIds[msg.id]}
                onToggleCollapse={(msgId, collapsed) => {
                  setCollapsedMessageIds(prev => ({ ...prev, [msgId]: collapsed }));
                  if (collapsed && !readMessageIds[msgId]) {
                    setReadMessageIds(prev => ({ ...prev, [msgId]: true }));
                  }
                }}
                onOpenImageLightbox={(url, title) => {
                  setLightboxImageUrl(url);
                  setLightboxTitle(title || "Pushed Slide");
                  setLightboxOpen(true);
                }}
              />
            ))}
          </div>
        )}

        {/* Messages Area */}
        <div 
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-3.5 space-y-3.5 z-10"
        >
          {presentation?.hideComments && (
            <div className={cn(
              "flex flex-col items-center justify-center p-8 text-center rounded-xl border border-dashed animate-in fade-in duration-500",
              isDarkChat ? "bg-slate-900/60 border-slate-700" : "bg-slate-50 border-slate-300"
            )}>
              <MessageSquareOff className="w-8 h-8 text-slate-400 mb-3" />
              <h3 className={cn("text-sm font-bold", isDarkChat ? "text-slate-200" : "text-slate-700")}>
                Chat Disabled
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                {canModerate 
                  ? "Chat disabled, enable it above to receive messages from audience"
                  : "The chat has been disabled"}
              </p>
            </div>
          )}
          {messages.length === 0 && polls.length === 0 && wordClouds.length === 0 && openEndedQuestions.length === 0 && !presentation?.hideComments && (
            <div className={cn(
              "h-full flex flex-col items-center justify-center",
              isDarkChat ? "text-slate-500" : "text-slate-300 opacity-50"
            )}>
              <MessageSquare className="w-8 h-8 mb-2 opacity-60" />
              <p className="text-xs font-medium">No messages yet</p>
            </div>
          )}

          {/* Render Polls, Word Clouds, and Messages interleaved chronologically by time (pinned messages are excluded from the main feed) */}
          {[...messages.filter(m => !m.isPinned).map(m => ({ ...m, type: 'message' as const })), 
            ...polls.map(p => ({ ...p, type: 'poll' as const })),
            ...(presentation?.showSlidePreview !== false ? wordClouds.map(w => ({ ...w, type: 'wordCloud' as const })) : []),
            ...(presentation?.showSlidePreview !== false ? openEndedQuestions.map(q => ({ ...q, type: 'openEndedQuestion' as const })) : [])]
            .sort((a, b) => {
              const timeA = ((a as any).timestamp || (a as any).createdAt)?.toMillis() || 0;
              const timeB = ((b as any).timestamp || (b as any).createdAt)?.toMillis() || 0;
              return timeA - timeB;
            })
            .map((item) => {
              const createdAt = (item as any).timestamp || (item as any).createdAt;
              const isInitiallyNew = createdAt && (Date.now() - createdAt.toMillis() < 5000);

              if (item.type === 'poll') {
                const poll = item as Poll;
                // Audience only sees active or closed polls, not drafts
                if (isChatOnly && !poll.active && !poll.expiresAt) return null;

                return (
                  <PollCard
                    key={item.id}
                    poll={poll}
                    user={user}
                    isChatOnly={isChatOnly}
                    canModerate={canModerateChat}
                    onVote={handleVote}
                    onMarkCorrect={handleMarkCorrect}
                    onToggleResults={handleToggleResults}
                    onClose={handleClosePoll}
                    onDelete={handleDeletePoll}
                    onStart={handleStartPoll}
                    onAdjustDuration={handleAdjustPollDuration}
                    onAdjustOptions={handleAdjustPollOptions}
                    initialCollapsed={isAllCollapsed}
                    isInitiallyNew={isInitiallyNew}
                    secondaryColor={secondaryColor}
                    isProjector={isProjector}
                    isDark={isDarkChat}
                    onOpenImageLightbox={(imageUrl, title) => {
                      setLightboxImageUrl(imageUrl);
                      setLightboxTitle(title);
                      setLightboxOpen(true);
                    }}
                    isStarting={isLaunchingInteraction}
                    forceCollapsed={collapsedMessageIds[poll.id]}
                    onToggleCollapse={(id, collapsed) => {
                      setCollapsedMessageIds(prev => ({ ...prev, [id]: collapsed }));
                    }}
                  />
                );
              } else if (item.type === 'wordCloud') {
                const cloud = item as WordCloud;
                // Audience only sees active or closed word clouds, not drafts
                if (isChatOnly && !cloud.active && !cloud.started) return null;

                return (
                  <WordCloudCard
                    key={item.id}
                    cloud={cloud}
                    canModerate={canModerateChat}
                    isChatOnly={isChatOnly}
                    user={user}
                    onToggleResults={handleToggleWordCloudResults}
                    onClose={handleCloseWordCloud}
                    onDelete={handleDeleteWordCloud}
                    onStart={handleStartWordCloud}
                    onAdjustDuration={handleAdjustWordCloudDuration}
                    onSubmit={handleWordCloudSubmit}
                    initialCollapsed={isAllCollapsed}
                    isInitiallyNew={isInitiallyNew}
                    secondaryColor={secondaryColor}
                    isProjector={isProjector}
                    isDark={isDarkChat}
                    forceCollapsed={collapsedMessageIds[cloud.id]}
                    onToggleCollapse={(id, collapsed) => {
                      setCollapsedMessageIds(prev => ({ ...prev, [id]: collapsed }));
                    }}
                  />
                );
              } else if (item.type === 'openEndedQuestion') {
                const q = item as OpenEndedQuestion;
                // Audience only sees active or closed questions, not drafts
                if (isChatOnly && !q.active && !q.started) return null;

                return (
                  <OpenEndedQuestionCard
                    key={item.id}
                    q={q}
                    user={user}
                    canModerate={canModerateChat}
                    onClose={handleCloseOpenEndedQuestion}
                    onDelete={handleDeleteOpenEndedQuestion}
                    onStart={handleStartOpenEndedQuestion}
                    onSubmit={handleOpenEndedQuestionSubmit}
                    onToggleResults={handleToggleOpenEndedResults}
                    onAdjustDuration={handleAdjustOpenEndedDuration}
                    initialCollapsed={isAllCollapsed}
                    isInitiallyNew={isInitiallyNew}
                    secondaryColor={secondaryColor}
                    isProjector={isProjector}
                    isDark={isDarkChat}
                    onOpenImageLightbox={(imageUrl, title) => {
                      setLightboxImageUrl(imageUrl);
                      setLightboxTitle(title);
                      setLightboxOpen(true);
                    }}
                    isStarting={isLaunchingInteraction}
                    forceCollapsed={collapsedMessageIds[q.id]}
                    onToggleCollapse={(id, collapsed) => {
                      setCollapsedMessageIds(prev => ({ ...prev, [id]: collapsed }));
                    }}
                  />
                );
              }

              const msg = item as Message;
              
              // Hide messages if hideComments is true
              if (presentation?.hideComments) {
                return null;
              }

              return (
                <MessageCard
                  key={msg.id}
                  msg={msg}
                  user={user}
                  canModerate={canModerateChat}
                  onLike={handleLikeMessage}
                  onDelete={handleDeleteMessage}
                  onTogglePin={handleTogglePinMessage}
                  initialCollapsed={isAllCollapsed}
                  isInitiallyNew={isInitiallyNew}
                  isPresenter={msg.isPresenterPost !== undefined ? msg.isPresenterPost : msg.userId === presentation?.presenterId}
                  isUnread={isProjector ? false : !readMessageIds[msg.id]}
                  isDark={isDarkChat}
                  onFocus={(msg) => {
                    setReadMessageIds(prev => ({ ...prev, [msg.id]: true }));
                    const isAlreadyFocused = focusedMessage?.id === msg.id;
                    if (isAlreadyFocused) {
                      setCollapsedMessageIds(prev => ({ ...prev, [msg.id]: true }));
                      setFocusedMessage(null);
                    } else {
                      setCollapsedMessageIds(prev => ({ ...prev, [msg.id]: false }));
                      setFocusedMessage(msg);
                    }
                  }}
                  forceCollapsed={collapsedMessageIds[msg.id]}
                  onToggleCollapse={(msgId, collapsed) => {
                    setCollapsedMessageIds(prev => ({ ...prev, [msgId]: collapsed }));
                    if (collapsed && !readMessageIds[msgId]) {
                      setReadMessageIds(prev => ({ ...prev, [msgId]: true }));
                    }
                  }}
                  onOpenImageLightbox={(url, title) => {
                    setLightboxImageUrl(url);
                    setLightboxTitle(title || "Pushed Slide");
                    setLightboxOpen(true);
                  }}
                />
              );
            })}
    </div>
  </div>

      {/* Input Area - Only visible for audience members (isChatOnly) */}
      {isChatOnly && !isProjector && (
        <div className={cn(
          "border-t shrink-0 pb-[env(safe-area-inset-bottom)]",
          isDarkChat ? "bg-slate-900 border-slate-800" : "bg-slate-50 border-slate-200"
        )}>
          {!user ? (
            <div className="p-4 text-center">
              <p className={cn("text-xs mb-3", isDarkChat ? "text-slate-400" : "text-slate-500")}>Connecting to chat...</p>
              <button 
                onClick={() => window.location.reload()}
                className="text-xs text-osu-orange hover:underline font-bold"
              >
                Refresh Page
              </button>
            </div>
          ) : user.isAnonymous && !hasJoined ? (
            <form onSubmit={handleJoin} className="p-4 flex flex-col gap-3">
              <div className="text-center mb-1">
                <h3 className={cn("text-sm font-bold", isDarkChat ? "text-slate-100" : "text-slate-900")}>
                  {isAttendanceActive ? "Join & Check-In" : "Join the Discussion"}
                </h3>
                <p className={cn("text-xs mt-1 mb-2", isDarkChat ? "text-slate-400" : "text-slate-500")}>
                  {isAttendanceActive
                    ? (urlToken 
                        ? "Enter your name and email to register attendance and join the chat." 
                        : "Enter your name, email, and select the matching screen icon to register attendance and join the chat.")
                    : "Enter your name and email to join the discussion."}
                </p>
                {urlToken && tokenTimeLeft !== null && isTokenValid && (
                  <div className="mt-2 py-1 px-3 bg-osu-orange/15 border border-osu-orange/30 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold text-osu-orange animate-pulse">
                    <Timer className="w-3.5 h-3.5" />
                    <span>Time left to check-in: {tokenTimeLeft}</span>
                  </div>
                )}
                {!urlToken && isAttendanceActive && iconTimeLeft !== null && (
                  <div className="mt-2 py-1 px-3 bg-osu-orange/15 border border-osu-orange/30 rounded-lg inline-flex items-center gap-1.5 text-xs font-bold text-osu-orange animate-pulse">
                    <Timer className="w-3.5 h-3.5" />
                    <span>Screen Icon rotates in: {Math.ceil(iconTimeLeft)}</span>
                  </div>
                )}
              </div>

              {joinError && (
                <div className={cn(
                  "p-2.5 border rounded-lg text-xs font-semibold text-center flex items-center justify-center gap-1.5 animate-in fade-in duration-200",
                  isDarkChat ? "bg-red-950/50 border-red-500/40 text-red-300" : "bg-red-50 border-red-200 text-red-700"
                )}>
                  <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0" />
                  <span>{joinError}</span>
                </div>
              )}

              {isAttendanceActive && !urlToken && (
                <div className="space-y-2 animate-in fade-in slide-in-from-top-2 duration-300">
                  <div className="flex justify-between items-baseline">
                    <label className={cn("block text-[10px] font-black uppercase tracking-wider", isDarkChat ? "text-slate-400" : "text-slate-600")}>
                      Verify Screen Icon
                    </label>
                    {iconTimeLeft !== null && (
                      <span className={cn(
                        "text-[9px] font-black tracking-wider",
                        iconTimeLeft <= 3 ? "text-red-500 animate-pulse" : "text-osu-orange"
                      )}>
                        Rotates in {Math.ceil(iconTimeLeft)}
                      </span>
                    )}
                  </div>
                  <p className={cn("text-[10px] leading-normal mb-1", isDarkChat ? "text-slate-400" : "text-slate-500")}>
                    Select the medical icon shown on the presenter's screen to verify attendance:
                  </p>

                  {/* Visual Progress Bar */}
                  {iconTimeLeft !== null && (
                    <div className={cn(
                      "w-full h-1 rounded-full overflow-hidden relative border",
                      isDarkChat ? "bg-slate-950 border-slate-900/50" : "bg-slate-200 border-slate-300/50"
                    )}>
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-100 ease-linear",
                          iconTimeLeft <= 3 ? "bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.5)]" : "bg-osu-orange"
                        )}
                        style={{ width: `${(iconTimeLeft / 10) * 100}%` }}
                      />
                    </div>
                  )}

                  <div className={cn(
                    "grid grid-cols-4 gap-2.5 p-3 border rounded-xl overflow-hidden shadow-inner",
                    isDarkChat ? "bg-slate-950 border-slate-800" : "bg-white border-slate-200"
                  )}>
                    {iconGrid.map((iconName, idx) => {
                      const isSelected = selectedIcon === iconName;
                      return (
                        <button
                          key={`${iconName}-${idx}`}
                          type="button"
                          onClick={() => setSelectedIcon(iconName)}
                          className={cn(
                            "h-10 rounded-lg flex items-center justify-center transition-all duration-200 border cursor-pointer",
                            isSelected
                              ? "bg-osu-orange/20 border-osu-orange text-osu-orange shadow-[0_0_8px_rgba(235,93,0,0.4)] scale-95"
                              : isDarkChat
                                ? "bg-slate-900/60 border-slate-800/80 text-slate-400 hover:text-white hover:border-slate-700 hover:bg-slate-900"
                                : "bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-900 hover:border-slate-300 hover:bg-slate-100"
                          )}
                          title={iconName}
                        >
                          <MedicalIcon name={iconName} className="w-5 h-5" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <input
                type="text"
                placeholder="Your Name (required)"
                value={joinNameInput}
                onChange={(e) => setJoinNameInput(e.target.value)}
                required
                className={cn(
                  "w-full px-3 py-2 text-base border rounded-md focus:outline-none focus:ring-2 focus:ring-osu-orange",
                  isDarkChat
                    ? "bg-slate-800 border-slate-700 text-slate-100 placeholder-slate-400"
                    : "bg-white border-slate-200 text-slate-900 placeholder-slate-400"
                )}
              />
              <input
                type="email"
                placeholder="Email address (required)"
                value={joinEmailInput}
                onChange={(e) => setJoinEmailInput(e.target.value)}
                required
                className={cn(
                  "w-full px-3 py-2 text-base border rounded-md focus:outline-none focus:ring-2 focus:ring-osu-orange",
                  isDarkChat
                    ? "bg-slate-800 border-slate-700 text-slate-100 placeholder-slate-400"
                    : "bg-white border-slate-200 text-slate-900 placeholder-slate-400"
                )}
              />
              <button
                type="submit"
                disabled={isValidatingToken || !joinNameInput.trim() || !joinEmailInput.trim() || (isAttendanceActive && !urlToken && !selectedIcon)}
                className={cn(
                  "w-full bg-osu-orange disabled:cursor-not-allowed text-white font-bold py-2 px-4 rounded-md hover:bg-[#c03900] transition-colors text-sm flex items-center justify-center gap-1.5 shadow-sm",
                  isDarkChat ? "disabled:bg-slate-800 disabled:text-slate-500" : "disabled:bg-slate-200 disabled:text-slate-400"
                )}
              >
                {isValidatingToken ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking In...</span>
                  </>
                ) : (
                  <span>{isAttendanceActive ? "Join Chat & Check-In" : "Join Chat"}</span>
                )}
              </button>
            </form>
          ) : (
            <div className="p-3 flex flex-col gap-2">
              {user.isAnonymous && (
                <div className="flex justify-between items-start px-1">
                  <div className="flex flex-col gap-1.5">
                    <span className={cn("text-xs", isDarkChat ? "text-slate-400" : "text-slate-500")}>
                      Posting as: <span className={cn("font-semibold", isDarkChat ? "text-slate-200" : "text-slate-800")}>
                        {isPostingAnonymously
                          ? `Anonymous ${user.uid.slice(0, 4)}` 
                          : (guestName || (guestEmail ? guestEmail.split('@')[0] : `Guest ${user.uid.slice(0, 4)}`))}
                      </span>
                    </span>
                    {(guestName || guestEmail || presentation?.allowAnonymousChat || !isAttendanceActive) && (
                      <label className={cn("flex items-center gap-1.5 text-xs cursor-pointer", isDarkChat ? "text-slate-300" : "text-slate-600")}>
                        <input 
                          type="checkbox" 
                          checked={isPostingAnonymously}
                          onChange={(e) => setIsPostingAnonymously(e.target.checked)}
                          className={cn(
                            "rounded text-osu-orange focus:ring-osu-orange",
                            isDarkChat ? "border-slate-600 bg-slate-800" : "border-slate-300 bg-white"
                          )}
                        />
                        Post Anonymously
                      </label>
                    )}
                  </div>
                  <button 
                    onClick={handleLeave}
                    className="text-xs text-osu-orange hover:underline mt-0.5 font-semibold"
                  >
                    {hasJoined ? "Change" : "Add Name"}
                  </button>
                </div>
              )}
              {hasActiveInteractive && (
                <div className={cn(
                  "mb-1 px-2.5 py-1.5 border rounded-lg flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-300",
                  isDarkChat ? "bg-blue-950/60 border-blue-500/30" : "bg-blue-50 border-blue-200"
                )}>
                  <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                  <p className={cn("text-[10px] font-bold uppercase tracking-tight", isDarkChat ? "text-blue-300" : "text-blue-700")}>Active Activity: Chat Paused</p>
                </div>
              )}
              {isWithinBuffer && !hasActiveInteractive && (
                <div className={cn(
                  "mb-1 px-2.5 py-1.5 border rounded-lg flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-300",
                  isDarkChat ? "bg-amber-950/60 border-amber-500/30" : "bg-amber-50 border-amber-200"
                )}>
                  <div className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                  <p className={cn("text-[10px] font-bold uppercase tracking-tight", isDarkChat ? "text-amber-300" : "text-amber-700")}>
                    Activity Ended: Chat Paused ({bufferRemainingSeconds})
                  </p>
                </div>
              )}
              {presentation?.hideComments && !hasActiveInteractive && !isWithinBuffer && (
                <div className={cn(
                  "mb-1 px-2.5 py-1.5 border rounded-lg flex items-center gap-2 animate-in slide-in-from-bottom-2 duration-300",
                  isDarkChat ? "bg-red-950/60 border-red-500/30" : "bg-red-50 border-red-200"
                )}>
                  <div className="w-1.5 h-1.5 bg-red-500 rounded-full" />
                  <p className={cn("text-[10px] font-bold uppercase tracking-tight", isDarkChat ? "text-red-300" : "text-red-700")}>Chat Disabled by Presenter</p>
                </div>
              )}
              <form onSubmit={handleSendMessage} className="flex gap-2">
                <input
                  type="text"
                  placeholder={
                    hasActiveInteractive 
                      ? "Chat paused for active activity..." 
                      : isWithinBuffer
                        ? `Chat paused (${bufferRemainingSeconds})...`
                        : presentation?.hideComments 
                          ? "Chat disabled by presenter..." 
                          : "Type a message..."
                  }
                  disabled={hasActiveInteractive || isWithinBuffer || presentation?.hideComments}
                  className={cn(
                    "flex-1 min-w-0 px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-osu-orange transition-all",
                    (hasActiveInteractive || isWithinBuffer || presentation?.hideComments)
                      ? isDarkChat
                        ? "bg-slate-800/50 border-slate-800 text-slate-500 cursor-not-allowed italic"
                        : "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed italic"
                      : isDarkChat
                        ? "border-slate-700 bg-slate-800 text-slate-100 placeholder-slate-400"
                        : "border-slate-200 bg-white text-slate-900 placeholder-slate-400"
                  )}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={hasActiveInteractive || isWithinBuffer || presentation?.hideComments || !inputText.trim()}
                  className={cn(
                    "shrink-0 p-2 rounded-lg transition-colors",
                    (hasActiveInteractive || isWithinBuffer || presentation?.hideComments || !inputText.trim())
                      ? isDarkChat
                        ? "bg-slate-800 text-slate-600 cursor-not-allowed"
                        : "bg-slate-200 text-slate-400 cursor-not-allowed"
                      : "bg-osu-orange text-white hover:bg-[#c03900] shadow-sm"
                  )}
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* Presenter-only Bottom Chat Input Area */}
      {!isChatOnly && !isProjector && user && (
        <div className="bg-white border-t border-slate-200 shrink-0 p-3" style={{ paddingBottom: 'calc(12px + env(safe-area-inset-bottom))' }}>
          <form onSubmit={handleSendMessage} className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                const isCurrentlyFullscreen = !!document.fullscreenElement;
                if (isCurrentlyFullscreen) {
                  localStorage.setItem('wasFullscreenBeforeFileChoice', 'true');
                }
                localStorage.setItem('activeDeckIsChoosingFile', 'true');

                const handleRestoreFullscreen = () => {
                  window.removeEventListener('focus', handleRestoreFullscreen);
                  // Use a small timeout to let browser finish focus transitions
                  setTimeout(() => {
                    localStorage.removeItem('activeDeckIsChoosingFile');
                    const wasFS = localStorage.getItem('wasFullscreenBeforeFileChoice') === 'true';
                    if (wasFS) {
                      localStorage.removeItem('wasFullscreenBeforeFileChoice');
                      if (!document.fullscreenElement) {
                        document.documentElement.requestFullscreen().catch(err => {
                          console.log("Could not auto-restore fullscreen after file dialog closed:", err);
                        });
                      }
                    }
                  }, 300);
                };

                window.addEventListener('focus', handleRestoreFullscreen);
                fileInputRef.current?.click();
              }}
              disabled={isUploadingFile}
              className={`shrink-0 p-1.5 rounded-md border border-slate-300 transition-colors flex items-center justify-center ${
                isUploadingFile 
                  ? "bg-slate-50 cursor-not-allowed" 
                  : "bg-white hover:bg-slate-50 text-slate-600 hover:text-purple-600"
              }`}
              title="Upload Document"
            >
              {isUploadingFile ? (
                <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
              ) : (
                <Paperclip className="w-4 h-4" />
              )}
            </button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              type="text"
              placeholder="Post as presenter..."
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
              data-bwignore="true"
              className="flex-1 min-w-0 px-3 py-1.5 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-osu-orange bg-white text-slate-800"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
            />
            <button
              type="submit"
              disabled={!inputText.trim()}
              className={`shrink-0 p-1.5 rounded-md transition-colors ${
                !inputText.trim() 
                  ? "bg-slate-200 text-slate-400 cursor-not-allowed" 
                  : "bg-osu-black text-white hover:bg-slate-800 shadow-sm"
              }`}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Word Cloud Creation Modal */}
      {showWordCloudModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full">
            <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
              <Cloud className="w-5 h-5 text-blue-500" />
              Create Word Cloud
            </h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">Prompt / Question</label>
                <input
                  type="text"
                  value={wordCloudPrompt}
                  onChange={(e) => setWordCloudPrompt(e.target.value)}
                  placeholder="e.g., Describe this topic in one word"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowWordCloudModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleCreateWordCloud()}
                disabled={!wordCloudPrompt.trim()}
                className="px-4 py-2 text-sm font-bold text-white bg-blue-500 hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                Create Word Cloud
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Open-Ended Question Creation Modal */}
      {showOpenEndedQuestionModal && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-xl shadow-2xl p-6 max-w-sm w-full">
            <h3 className="text-lg font-bold text-slate-900 mb-4 flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-green-500" />
              Create Open-Ended Question
            </h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">Prompt / Question</label>
                <input
                  type="text"
                  value={openEndedQuestionPrompt}
                  onChange={(e) => setOpenEndedQuestionPrompt(e.target.value)}
                  placeholder="e.g., What are your thoughts on this?"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-green-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowOpenEndedQuestionModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleCreateOpenEndedQuestion()}
                disabled={!openEndedQuestionPrompt.trim()}
                className="px-4 py-2 text-sm font-bold text-white bg-green-500 hover:bg-green-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                Create Question
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Spotlight Floating Draggable Panel */}
      {focusedMessage !== null && canModerate && (() => {
        const focusedIsPresenter = focusedMessage.isPresenterPost !== undefined
          ? focusedMessage.isPresenterPost
          : focusedMessage.userId === presentation?.presenterId;
        const focusedHasUrl = hasUrlInText(focusedMessage.text);
        const focusedHasAttachment = Boolean(focusedMessage.fileUrl && !focusedMessage.isPushedSlide);

        return (
          <motion.div 
            initial={{ scale: 0.9, opacity: 0, x: "-50%", y: "-50%" }} 
            animate={{ scale: 1, opacity: 1, x: "-50%", y: "-50%" }} 
            transition={{ type: "spring", duration: 0.4 }} 
            style={{
              left: `calc(50% + ${dragPosition.x}px)`,
              top: `calc(50% + ${dragPosition.y}px)`,
            }}
            className={cn(
              "fixed z-[9999] backdrop-blur-xl rounded-3xl shadow-2xl border-4 overflow-hidden text-slate-800 max-w-xl w-[90vw] md:w-full flex flex-col p-6 select-none",
              focusedHasUrl
                ? "bg-blue-50/95 border-blue-600/90 shadow-blue-500/15"
                : focusedIsPresenter
                  ? "bg-purple-50/95 border-purple-600/90 shadow-purple-500/15"
                  : "bg-white/95 border-orange-500/90 shadow-orange-500/15"
            )}
          >
            {/* Drag Handle Top Bar */}
            <div 
              onMouseDown={handleDragMouseDown}
              onTouchStart={handleDragTouchStart}
              className={cn(
                "w-full pt-1 pb-4 flex flex-col items-center justify-center cursor-grab border-b border-slate-200/70 active:cursor-grabbing shrink-0",
                isDragging && "cursor-grabbing"
              )}
              title="Drag to reposition spotlight window"
            >
              <div className="w-12 h-1.5 bg-slate-300 hover:bg-slate-400 transition-colors rounded-full mb-1.5" />
              <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                Floating Spotlight (Drag)
              </span>
            </div>

            {/* Close Button */}
            <button 
              onClick={() => {
                if (focusedMessage) {
                  setCollapsedMessageIds(prev => ({ ...prev, [focusedMessage.id]: true }));
                }
                setFocusedMessage(null);
              }}
              className="absolute top-4 right-4 p-2 bg-red-500 hover:bg-red-600 text-white hover:rotate-90 rounded-full transition-all duration-200 shadow-md focus:outline-none z-10 active:scale-95"
              title="Close Spotlight"
            >
              <X className="w-6 h-6 stroke-[3]" />
            </button>

            {/* Scrollable Content Wrapper */}
            <div className="pt-6 overflow-y-auto max-h-[60vh]">
              {/* Streamlined Sender Metadata Subtitle */}
              <div className="flex flex-col items-center gap-1 mb-4 pb-3 border-b border-slate-200/70 text-center">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Message Sender
                </span>
                <h4 className="text-lg md:text-xl font-black text-slate-900 uppercase tracking-tight flex items-center justify-center gap-2 flex-wrap">
                  {focusedMessage.userName || "Guest Participant"}
                  {focusedIsPresenter && (
                    <span className={cn(
                      "text-white text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider",
                      focusedHasUrl ? "bg-blue-600" : "bg-purple-600"
                    )}>
                      Presenter
                    </span>
                  )}
                  {focusedHasUrl && (
                    <span className="inline-flex items-center gap-1 bg-white/90 text-blue-700 border border-blue-300 text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider">
                      <Link2 className="w-3 h-3" />
                      Link
                    </span>
                  )}
                  {focusedHasAttachment && (
                    <span className={cn(
                      "inline-flex items-center gap-1 bg-white/90 border text-[9px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider",
                      focusedHasUrl
                        ? "text-blue-700 border-blue-300"
                        : focusedIsPresenter
                          ? "text-purple-700 border-purple-300"
                          : "text-orange-700 border-orange-300"
                    )}>
                      <Paperclip className="w-3 h-3" />
                      Attachment
                    </span>
                  )}
                </h4>
              </div>

              {/* Message Body */}
              {focusedMessage.text && (
                <div className={cn(
                  "text-xl md:text-2xl font-black leading-relaxed text-left px-1 my-5 md:my-7 break-words select-text",
                  focusedHasUrl
                    ? "text-blue-950"
                    : focusedIsPresenter
                      ? "text-purple-950"
                      : "text-osu-orange"
                )}>
                  {renderTextWithLinks(focusedMessage.text, false)}
                </div>
              )}

              {/* File Upload / Shared Document inside Spotlight */}
              {focusedMessage.fileUrl && (
                focusedMessage.isPushedSlide ? (
                  <div 
                    onClick={() => {
                      setLightboxImageUrl(focusedMessage.fileUrl!);
                      setLightboxTitle(focusedMessage.text || "Pushed Slide");
                      setLightboxOpen(true);
                    }}
                    className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-md hover:shadow-lg hover:border-osu-orange/50 transition-all cursor-pointer relative group/spotimg max-w-xl mx-auto w-full aspect-video flex flex-col justify-between"
                  >
                    <div className="flex-1 w-full p-3.5 relative flex items-center justify-center bg-slate-950 overflow-hidden">
                      <img 
                        src={focusedMessage.fileUrl} 
                        alt="Pushed Slide" 
                        className="max-w-full max-h-full object-contain opacity-90 group-hover/spotimg:opacity-100 transition-opacity duration-200" 
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/spotimg:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                        <span className="px-3 py-1.5 bg-slate-900/90 text-white text-[10px] font-black uppercase tracking-wider rounded-lg border border-white/10 shadow-lg select-none">
                          Click to Inspect / Zoom
                        </span>
                      </div>
                    </div>
                    <div className="p-2.5 bg-slate-900 border-t border-white/5 flex items-center justify-between text-white select-none shrink-0 text-left">
                      <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">Pushed Slide Preview</span>
                      <span className="text-xs text-osu-orange font-bold uppercase tracking-wider group-hover/spotimg:underline">Zoom In</span>
                    </div>
                  </div>
                ) : (
                  <div className={cn(
                    "p-4 rounded-2xl border-2 flex items-center justify-between gap-4 max-w-md mx-auto my-4 transition-all shadow-sm",
                    focusedHasUrl
                      ? "bg-blue-50/70 border-blue-200/80"
                      : "bg-purple-50/70 border-purple-200/80"
                  )}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={cn(
                        "p-2.5 rounded-xl flex items-center justify-center shrink-0",
                        focusedHasUrl ? "bg-blue-100 text-blue-700" : "bg-purple-100 text-purple-700"
                      )}>
                        <Download className="w-5 h-5 animate-pulse" />
                      </div>
                      <div className="min-w-0 flex flex-col items-start text-left">
                        <span className="font-extrabold text-slate-800 truncate block text-sm max-w-[200px]" title={focusedMessage.fileName}>
                          {focusedMessage.fileName || "Shared Document"}
                        </span>
                        {focusedMessage.fileSize !== undefined && focusedMessage.fileSize !== null && (
                          <span className="text-[10px] text-slate-500 font-bold mt-0.5 block">
                            {formatFileSize(focusedMessage.fileSize)}
                          </span>
                        )}
                      </div>
                    </div>
                    <a
                      href={focusedMessage.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download={focusedMessage.fileName || "download"}
                      className={cn(
                        "shrink-0 px-4 py-2 active:scale-[0.97] text-white rounded-xl transition-all shadow-md flex items-center justify-center gap-1.5 text-xs font-black uppercase tracking-wide select-none",
                        focusedHasUrl ? "bg-blue-600 hover:bg-blue-700" : "bg-purple-600 hover:bg-purple-700"
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Download className="w-4 h-4" />
                      <span>Download</span>
                    </a>
                  </div>
                )
              )}

              {/* Metadata Footer */}
              <div className="flex flex-wrap items-center justify-center gap-3 border-t border-slate-200/70 pt-6 mt-6">
                {(focusedMessage.slide !== undefined && focusedMessage.slide !== null) && (
                  <span className={cn(
                    "inline-flex items-center gap-1 px-5 py-2.5 rounded-xl text-sm font-black text-white uppercase tracking-widest shadow-lg border border-white/10 transition-all hover:scale-[1.02]",
                    focusedHasUrl
                      ? "bg-blue-600 shadow-blue-600/15"
                      : focusedIsPresenter
                        ? "bg-purple-600 shadow-purple-600/15"
                        : "bg-osu-orange shadow-orange-600/15"
                  )}>
                    Slide {focusedMessage.slide}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-black bg-amber-400 text-slate-950 shadow-lg border border-amber-300/20 transition-all hover:scale-[1.02]">
                  <ThumbsUp className="w-4 h-4 fill-current" />
                  {focusedMessage.likes || 0} Likes
                </span>
                <span className="inline-flex items-center gap-1 px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-500 border border-slate-200/50">
                  {focusedMessage.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            </div>
          </motion.div>
        );
      })()}
      {/* Pushed Slide Lightbox Modal */}
      <ImageLightboxModal
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        imageUrl={lightboxImageUrl}
        title={lightboxTitle}
      />
    </div>
  );
};
