import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Monitor, Clock, Maximize, Minimize, Link2, Link2Off, Sun, Moon, Loader2, AlertCircle, Eye, EyeOff, Download, ShieldAlert, X, Tv, UserCheck, LogOut } from 'lucide-react';
import { useBridge } from '../contexts/BridgeContext';
import { collection, getDocs, query, orderBy, doc, onSnapshot, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

interface HeaderProps {
  presentationId?: string | null;
  showAttendance?: boolean;
  onNewSession?: (mode: 'same' | 'different') => Promise<void>;
  pinCode?: string | null;
  isSharingPresentation?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ presentationId, showAttendance, onNewSession, pinCode, isSharingPresentation = false }) => {
  const { isBridgeConnected, setUseWithoutBridge } = useBridge();
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);
  const [isWakeLockLoading, setIsWakeLockLoading] = useState(false);
  const [wakeLockError, setWakeLockError] = useState<string | null>(null);
  const [wakeLock, setWakeLock] = useState<any>(null);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isDownloading, setIsDownloading] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  const [showSlidePreview, setShowSlidePreview] = useState(true);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasOpenedProjector, setHasOpenedProjector] = useState(false);
  const [isLocallySharing, setIsLocallySharing] = useState(false);
  const projectorWindowRef = useRef<Window | null>(null);

  useEffect(() => {
    const handleStarted = () => setIsLocallySharing(true);
    const handleStopped = () => setIsLocallySharing(false);

    window.addEventListener('activedeck-stream-started', handleStarted);
    window.addEventListener('activedeck-stream-stopped', handleStopped);

    const handleProjOpened = () => setHasOpenedProjector(true);
    const handleProjClosed = () => setHasOpenedProjector(false);
    window.addEventListener('activedeck-projector-opened', handleProjOpened);
    window.addEventListener('activedeck-projector-closed', handleProjClosed);

    let bc: BroadcastChannel | null = null;
    let heartbeatTimeout: any = null;

    try {
      bc = new BroadcastChannel('activedeck-stream');
      bc.onmessage = (event) => {
        if (event.data?.type === 'stream-started') {
          setIsLocallySharing(true);
        } else if (event.data?.type === 'stream-stopped') {
          setIsLocallySharing(false);
        } else if (event.data?.type === 'close-projector') {
          setIsLocallySharing(false);
          setHasOpenedProjector(false);
        } else if (event.data?.type === 'projector-opened' || event.data?.type === 'projector-alive') {
          setHasOpenedProjector(true);
          // If no heartbeat for 5s, assume closed
          if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
          heartbeatTimeout = setTimeout(() => {
            setHasOpenedProjector(false);
          }, 5000);
        } else if (event.data?.type === 'projector-closed') {
          if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
          setHasOpenedProjector(false);
        }
      };

      // Query if projector is already open
      bc.postMessage({ type: 'projector-ping' });
    } catch (e) {
      console.warn('Header: BroadcastChannel error:', e);
    }

    if ((window as any).activeDeckStream?.active) {
      setIsLocallySharing(true);
    }

    return () => {
      window.removeEventListener('activedeck-stream-started', handleStarted);
      window.removeEventListener('activedeck-stream-stopped', handleStopped);
      window.removeEventListener('activedeck-projector-opened', handleProjOpened);
      window.removeEventListener('activedeck-projector-closed', handleProjClosed);
      if (heartbeatTimeout) clearTimeout(heartbeatTimeout);
      if (bc) bc.close();
    };
  }, []);

  // When presentationId or sharing status changes, ping to verify if projector is currently alive
  useEffect(() => {
    try {
      const channel = new BroadcastChannel('activedeck-stream');
      channel.postMessage({ type: 'projector-ping' });
      channel.close();
    } catch (e) {}
  }, [presentationId, isSharingPresentation, isLocallySharing]);

  const isSharing = isSharingPresentation || isLocallySharing;
  const shouldPulsateProjector = isSharing && !hasOpenedProjector;

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen();
      } catch (err) {
        console.error("Header: Error attempting to enable fullscreen:", err);
      }
    } else {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      }
    }
  };

  useEffect(() => {
    if (!presentationId) return;
    const unsub = onSnapshot(doc(db, 'presentations', presentationId), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setShowSlidePreview(data.showSlidePreview !== false);
        setChatEnabled(data.chatEnabled !== false);
      }
    }, (err) => {
      console.warn("Header: Error reading showSlidePreview or chatEnabled:", err);
    });
    return () => unsub();
  }, [presentationId]);

  const handleTogglePPT = async () => {
    if (!presentationId) return;
    const nextVal = !showSlidePreview;
    setShowSlidePreview(nextVal);
    try {
      await updateDoc(doc(db, 'presentations', presentationId), {
        showSlidePreview: nextVal
      });
    } catch (err) {
      console.error("Header: Error updating showSlidePreview:", err);
    }
  };

  const handleToggleChat = async () => {
    if (!presentationId) return;
    const nextVal = !chatEnabled;
    setChatEnabled(nextVal);
    try {
      await updateDoc(doc(db, 'presentations', presentationId), {
        chatEnabled: nextVal
      });
    } catch (err) {
      console.error("Header: Error updating chatEnabled:", err);
    }
  };

  const fetchAttendanceRecords = async () => {
    if (!presentationId) return null;
    const attendanceRef = collection(db, 'presentations', presentationId, 'attendance');
    const qAttendance = query(attendanceRef, orderBy('checkedInAt', 'desc'));
    const querySnapshot = await getDocs(qAttendance);

    const records = querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as any[];

    if (records.length === 0) {
      throw new Error("NO_RECORDS");
    }

    const headers = ["Student Name", "Email Address", "Checked-In Timestamp", "Join Method", "Slide", "Institution", "Verification Status"];
    const rows = records.map(record => {
      const timestampString = record.checkedInAt 
        ? new Date(record.checkedInAt.seconds * 1000).toLocaleString() 
        : 'Pending Server Timestamp...';
      const slideString = record.slide !== null && record.slide !== undefined ? `Slide ${record.slide}` : '—';
      return [
        `"${(record.name || '').replace(/"/g, '""')}"`,
        `"${(record.email || '').replace(/"/g, '""')}"`,
        `"${timestampString}"`,
        `"${record.authMethod || 'QR'}"`,
        `"${slideString}"`,
        `"${(record.institutionName || 'Custom / Active Theme').replace(/"/g, '""')}"`,
        `"Verified Check-In"`
      ];
    });

    const csvText = [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
    return csvText;
  };

  const handleDownloadAttendance = async () => {
    setIsDownloading(true);
    try {
      const csvText = await fetchAttendanceRecords();
      if (!csvText) return;

      const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(csvText);
      const link = document.createElement("a");
      link.setAttribute("href", csvContent);
      link.setAttribute("download", `activedeck_attendance_session_${presentationId.substring(0, 8)}.csv`);
      link.click();
      setIsExportModalOpen(false);
    } catch (err: any) {
      if (err.message === "NO_RECORDS") {
        alert("No students have checked in yet for this session.");
      } else {
        console.error("Error downloading attendance CSV:", err);
        alert("Failed to download attendance: " + (err?.message || err));
      }
    } finally {
      setIsDownloading(false);
    }
  };



  const [isNewSessionModalOpen, setIsNewSessionModalOpen] = useState(false);
  const [isStartingNewSession, setIsStartingNewSession] = useState(false);

  const handleNewSession = () => {
    setIsNewSessionModalOpen(true);
  };

  const executeNewSession = async (mode: 'same' | 'different') => {
    setIsStartingNewSession(true);
    setHasOpenedProjector(false);
    setIsLocallySharing(false);
    try {
      const channel = new BroadcastChannel('activedeck-stream');
      channel.postMessage({ type: 'close-projector' });
      channel.close();
    } catch (err) {
      console.error("Header: Failed to broadcast close-projector:", err);
    }

    try {
      const channel = new BroadcastChannel('activedeck-session');
      channel.postMessage({ type: 'session-ended', presentationId });
      channel.close();
    } catch (err) {
      console.error("Header: Failed to broadcast session-ended:", err);
    }

    if (onNewSession) {
      try {
        await onNewSession(mode);
      } catch (err) {
        console.error("Header: Error starting new session:", err);
      } finally {
        setIsStartingNewSession(false);
        setIsNewSessionModalOpen(false);
      }
    } else {
      if (presentationId) {
        try {
          await updateDoc(doc(db, 'presentations', presentationId), {
            isEnded: true,
            active: false,
            isPresentationActive: false,
            currentSlide: 0,
            endedAt: serverTimestamp()
          });
        } catch (e) {
          console.error("Header: Failed to mark presentation as ended:", e);
        }
      }
      if (mode === 'different') {
        sessionStorage.removeItem('activePresenterEmail');
        sessionStorage.removeItem('activeDeckViewingAs');
        sessionStorage.removeItem('activeDeckAdminOriginalEmail');
        sessionStorage.removeItem('activeDeckSelectedId');
        sessionStorage.removeItem('activeDeckTeamsNotifiedEmail');
        localStorage.removeItem('activeDeckLastPresenterEmail');
      }
      sessionStorage.removeItem('activePresenterPresentationId');
      sessionStorage.setItem('activeDeckForceNewSession', 'true');
      const targetUrl = window.location.origin + window.location.pathname;
      if (window.location.href === targetUrl) {
        window.location.reload();
      } else {
        window.location.href = targetUrl;
      }
    }
  };

  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const hours = currentTime.getHours();
  const displayHours = (hours % 12 || 12).toString().padStart(2, '0');
  const minutes = currentTime.getMinutes().toString().padStart(2, '0');
  const seconds = currentTime.getSeconds().toString().padStart(2, '0');
  const amPm = hours >= 12 ? 'PM' : 'AM';

  // Centralized state cleanup and default-to-hidden behavior when modal is closed
  useEffect(() => {
    if (!isAdminModalOpen) {
      setAdminPassword('');
      setShowPassword(false);
      setPasswordError(null);
    }
  }, [isAdminModalOpen]);

  // Handle closing modal via Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAdminModalOpen(false);
      }
    };
    if (isAdminModalOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAdminModalOpen]);

  useEffect(() => {
    console.log('Header - Component mounted');
    return () => console.log('Header - Component unmounted');
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);



  const toggleWakeLock = async () => {
    if (!('wakeLock' in navigator)) {
      console.warn("Wake Lock API not supported in this browser.");
      return;
    }

    if (isWakeLockLoading) return;
    setWakeLockError(null);

    try {
      setIsWakeLockLoading(true);
      if (!isWakeLockActive) {
        console.log("Header - Attempting to acquire Wake Lock...");
        const lock = await (navigator as any).wakeLock.request('screen');
        console.log("Header - Wake Lock acquired successfully");
        
        setWakeLock(lock);
        setIsWakeLockActive(true);
        
        lock.addEventListener('release', () => {
          console.log("Header - Wake Lock was released by the system");
          setIsWakeLockActive(false);
          setWakeLock(null);
        });
      } else {
        if (wakeLock) {
          console.log("Header - Releasing Wake Lock manually...");
          await wakeLock.release();
          setWakeLock(null);
          setIsWakeLockActive(false);
        }
      }
    } catch (err: any) {
      console.error("Header - Wake Lock error details:", {
        name: err.name,
        message: err.message,
        stack: err.stack
      });
      
      if (err.name === 'NotAllowedError') {
        setWakeLockError("Blocked by browser policy. Try opening in a new tab.");
      } else {
        setWakeLockError("Failed to activate wake lock.");
      }
      
      setIsWakeLockActive(false);
      setWakeLock(null);
    } finally {
      setIsWakeLockLoading(false);
    }
  };

  // Re-acquire wake lock if it was active and visibility changes
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (isWakeLockActive && document.visibilityState === 'visible' && 'wakeLock' in navigator) {
        try {
          const lock = await (navigator as any).wakeLock.request('screen');
          setWakeLock(lock);
        } catch (err: any) {
          if (err.name !== 'NotAllowedError') {
            console.error("Re-acquiring Wake Lock error:", err);
          }
          setIsWakeLockActive(false);
          setWakeLock(null);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [isWakeLockActive]);

  return (
    <div className={`p-4 bg-white border-b border-slate-200 h-14 py-1.5 relative w-full flex-shrink-0 ${(isAdminModalOpen || isExportModalOpen || isNewSessionModalOpen) ? 'z-[200]' : 'z-50'}`}>
      <div className="flex items-center justify-between relative h-full">
        <div className="flex items-center gap-2 z-10 shrink-0">
          
          <button 
            onClick={() => !isBridgeConnected && setUseWithoutBridge(false)}
            disabled={isBridgeConnected}
            className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider transition-all duration-300 ${
              isBridgeConnected 
                ? 'bg-green-50 border-green-200 text-green-600 cursor-default' 
                : 'bg-red-50 border-red-200 text-red-600 hover:bg-red-100 hover:border-red-300 cursor-pointer'
            }`}
            title={!isBridgeConnected ? "Click to setup bridge" : "Bridge is connected"}
          >
            {isBridgeConnected ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3" />}
            {isBridgeConnected ? 'Bridge Online' : 'Bridge Offline'}
          </button>

          {(presentationId || sessionStorage.getItem('activePresenterEmail')) && (
            <button
              onClick={handleNewSession}
              className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-black uppercase tracking-wider rounded-lg transition-all shadow-sm active:scale-95 cursor-pointer"
              title="Start a new presentation session (Resets chat & attendance)"
            >
              <Monitor className="w-3 h-3 text-osu-orange" />
              <span>New Session</span>
            </button>
          )}

          {presentationId && (
            <button
              onClick={() => {
                if (!presentationId) return;

                if (projectorWindowRef.current && !projectorWindowRef.current.closed) {
                  projectorWindowRef.current.focus();
                  setHasOpenedProjector(true);
                  return;
                }

                const url = new URL(window.location.href);
                url.searchParams.set('id', presentationId);
                if (pinCode) {
                  url.searchParams.set('pin', pinCode);
                }
                url.searchParams.set('view', 'projector');
                const projWin = window.open(url.toString(), '_blank', 'popup=yes,width=1280,height=720,resizable=yes,scrollbars=yes');
                projectorWindowRef.current = projWin;
                setHasOpenedProjector(true);
                window.dispatchEvent(new CustomEvent('activedeck-projector-opened'));
                try {
                  const channel = new BroadcastChannel('activedeck-stream');
                  channel.postMessage({ type: 'projector-opened' });
                  channel.postMessage({ type: 'projector-alive' });
                  channel.close();
                } catch (e) {}

                if (projWin) {
                  const checkClosedTimer = setInterval(() => {
                    try {
                      if (projWin.closed) {
                        clearInterval(checkClosedTimer);
                        projectorWindowRef.current = null;
                        setHasOpenedProjector(false);
                        window.dispatchEvent(new CustomEvent('activedeck-projector-closed'));
                        try {
                          const channel = new BroadcastChannel('activedeck-stream');
                          channel.postMessage({ type: 'projector-closed' });
                          channel.close();
                        } catch (e) {}
                      }
                    } catch {
                      clearInterval(checkClosedTimer);
                    }
                  }, 1000);
                }
              }}
              className={`relative flex items-center gap-1.5 px-2.5 py-1 bg-osu-orange hover:bg-[#c03900] text-white text-[11px] font-black uppercase tracking-wider rounded-lg transition-all active:scale-95 cursor-pointer ${
                shouldPulsateProjector
                  ? 'animate-projector-pulse ring-2 ring-green-400 ring-offset-2 ring-offset-slate-800 shadow-lg shadow-green-500/50'
                  : 'shadow-sm'
              }`}
              title="Launch Projector Mode in a new window"
            >
              {shouldPulsateProjector && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5 pointer-events-none">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-90"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-400 ring-1 ring-white"></span>
                </span>
              )}
              <Tv className="w-3 h-3 text-white" />
              <span>Projector Mode</span>
            </button>
          )}
        </div>

        {/* Centered ActiveDeck Logo */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
            <h1 
              className="pointer-events-auto text-xl font-black tracking-tight text-slate-800 cursor-pointer hover:opacity-80 transition-opacity flex items-center gap-1.5"
              onClick={() => {
                console.log('Header - Admin click');
                setIsAdminModalOpen(true);
              }}
            >
              <span>Active<span className="text-osu-orange">Deck</span></span>
            </h1>
        </div>

        <div className="flex items-center gap-2 z-10 shrink-0">
          {/* PPT Preview Toggle (only visible to presenters) */}
          {presentationId && onNewSession && (
            <div className="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shadow-xs select-none">
              <span className={`text-[10px] font-black uppercase tracking-wider transition-colors duration-200 ${!showSlidePreview ? 'text-blue-500' : 'text-slate-400'}`}>
                Basic
              </span>
              <button
                onClick={handleTogglePPT}
                className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  showSlidePreview ? 'bg-osu-orange' : 'bg-slate-350'
                }`}
                title={showSlidePreview ? "Advanced Mode (Show next slide preview, selector, and all features)" : "Basic Mode (Show only current slide and MCQ)"}
              >
                <span
                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow ring-0 transition duration-205 ease-in-out ${
                    showSlidePreview ? 'translate-x-3.5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className={`text-[10px] font-black uppercase tracking-wider transition-colors duration-200 ${showSlidePreview ? 'text-osu-orange' : 'text-slate-400'}`}>
                Advanced
              </span>
            </div>
          )}

          {/* Chat Toggle Switch (only visible to presenters) */}
          {presentationId && onNewSession && (
            <div className="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shadow-xs select-none">
              <span className="text-slate-600 font-black uppercase text-[10px] tracking-wider">
                Chat:
              </span>
              <button
                onClick={handleToggleChat}
                className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                  chatEnabled ? 'bg-osu-orange' : 'bg-slate-350'
                }`}
                title={chatEnabled ? "Disable Chat & Interactive Features" : "Enable Chat & Interactive Features"}
              >
                <span
                  className={`pointer-events-none inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow ring-0 transition duration-205 ease-in-out ${
                    chatEnabled ? 'translate-x-3.5' : 'translate-x-0'
                  }`}
                />
              </button>
              <span className={`text-[10px] font-black uppercase tracking-wider w-8 text-left ${chatEnabled ? 'text-osu-orange' : 'text-red-500 font-bold'}`}>
                {chatEnabled ? 'On' : 'Off'}
              </span>
            </div>
          )}


          <div className="flex items-center gap-1.5 text-sm font-mono font-bold text-slate-800 bg-white px-2 py-0.5 rounded-lg border border-osu-orange shadow-xs">
            <Clock className="w-3.5 h-3.5 text-osu-orange" />
            <div className="flex items-baseline">
              <span>{displayHours}:{minutes}</span>
              <span className="text-[0.7em] opacity-60 ml-0.5">:{seconds}</span>
              <span className="text-[0.8em] ml-1 font-sans font-black text-osu-orange">{amPm}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 border-l border-slate-200 pl-2 relative">
            {wakeLockError && (
              <div className="absolute bottom-full right-0 mb-2 w-48 p-2 bg-red-600 text-white text-[10px] rounded shadow-lg animate-in fade-in slide-in-from-bottom-1">
                {wakeLockError}
              </div>
            )}
            

            <button 
              onClick={toggleWakeLock}
              disabled={isWakeLockLoading}
              className={`p-1.5 rounded-md transition-colors ${
                isWakeLockActive 
                  ? 'bg-amber-50 text-amber-600' 
                  : wakeLockError
                    ? 'bg-red-50 text-red-600'
                    : 'hover:bg-slate-100 text-slate-600'
              } ${isWakeLockLoading ? 'opacity-50 cursor-wait' : ''}`}
              title={isWakeLockActive ? "Screen Wake Lock Active" : wakeLockError || "Keep Screen Awake"}
            >
              {isWakeLockLoading ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isWakeLockActive ? (
                <Sun className="w-5 h-5 animate-pulse" />
              ) : wakeLockError ? (
                <AlertCircle className="w-5 h-5" />
              ) : (
                <Moon className="w-5 h-5" />
              )}
            </button>

            <button
              onClick={toggleFullscreen}
              className="p-1.5 rounded-md transition-colors hover:bg-slate-100 text-slate-600 cursor-pointer"
              title={isFullscreen ? "Exit Full Screen" : "Enter Full Screen"}
            >
              {isFullscreen ? (
                <Minimize className="w-5 h-5 text-osu-orange" />
              ) : (
                <Maximize className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Admin Password Modal */}
      {isAdminModalOpen && createPortal(
        <div 
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setIsAdminModalOpen(false)}
        >
          <div 
            className="bg-slate-900 border border-slate-800 rounded-xl shadow-2xl p-6 max-w-sm w-full text-slate-100 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-white mb-2">Admin Portal Access</h3>
            <p className="text-xs text-slate-400 mb-4">Please enter the administrator password to access the portal.</p>
            
            <form 
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (adminPassword === '@dm1N') {
                  console.log('Header - Password correct, setting hash');
                  setIsAdminModalOpen(false);
                  window.location.hash = '#admin';
                  window.dispatchEvent(new Event('hashchange'));
                } else {
                  setPasswordError('Invalid password');
                }
              }} 
              className="space-y-4"
            >
              <div className="space-y-1 relative">
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={adminPassword}
                    onChange={(e) => {
                      setAdminPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    placeholder="••••••••"
                    required
                    autoFocus
                    autoComplete="off"
                    data-1p-ignore
                    data-lpignore="true"
                    data-bwignore="true"
                    data-form-type="other"
                    className="w-full h-10 rounded px-3 pr-10 text-sm text-white bg-slate-800 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-osu-orange"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {passwordError && (
                  <p className="text-xs text-red-500 font-bold mt-1 animate-in slide-in-from-top-1 duration-200">{passwordError}</p>
                )}
              </div>

              <div className="flex justify-end gap-3 mt-6 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAdminModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-bold text-white bg-osu-orange hover:bg-[#c03900] rounded-lg transition-colors shadow-lg shadow-orange-500/15"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Attendance Export Modal */}
      {isExportModalOpen && createPortal(
        <div 
          className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setIsExportModalOpen(false)}
        >
          <div 
            className="bg-slate-900 border border-slate-800 rounded-xl shadow-2xl p-6 max-w-sm w-full text-slate-100 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-start mb-4">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-500 animate-pulse" />
                FERPA Security Alert
              </h3>
              <button 
                onClick={() => setIsExportModalOpen(false)}
                className="text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="bg-amber-950/20 border border-amber-500/20 rounded-lg p-3 text-xs text-amber-300/90 leading-relaxed mb-6">
              <strong>Warning:</strong> Displaying student names, emails, or check-in records on a screen visible to others (such as a projector or screen share) violates FERPA privacy protections. Please pause or turn off your screen sharing before viewing or exporting attendance.
            </div>

            <div className="space-y-4">
              <button
                type="button"
                onClick={handleDownloadAttendance}
                disabled={isDownloading}
                className="w-full h-11 bg-osu-orange hover:bg-[#c03900] disabled:bg-slate-800 disabled:text-slate-650 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-widest rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-orange-500/10 flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>Download Attendance CSV</span>
              </button>
            </div>
            
            <div className="flex justify-end mt-6 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white rounded-lg transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* New Session Presenter Choice Modal */}
      {isNewSessionModalOpen && createPortal(
        <div 
          className="fixed inset-0 z-[100000] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200 select-none"
          onClick={() => {
            if (!isStartingNewSession) setIsNewSessionModalOpen(false);
          }}
        >
          <div 
            className="bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl p-6 sm:p-8 max-w-md w-full text-slate-100 animate-in zoom-in-95 duration-200 relative text-center space-y-6"
            onClick={(e) => e.stopPropagation()}
          >
            <button 
              type="button"
              disabled={isStartingNewSession}
              onClick={() => setIsNewSessionModalOpen(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-full hover:bg-slate-800 transition-colors disabled:opacity-30 cursor-pointer"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-16 h-16 bg-osu-orange/10 border border-osu-orange/20 text-osu-orange rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-orange-500/10">
              <Monitor className="w-8 h-8 animate-pulse text-osu-orange" />
            </div>

            <div className="space-y-2">
              <h2 className="text-xl font-black uppercase tracking-wide text-white">Start New Session</h2>
              <p className="text-xs text-slate-400 leading-relaxed max-w-sm mx-auto">
                Select whether you are continuing with the current presenter or handing over to a different presenter.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              {/* Option 1: Same Presenter */}
              <button
                type="button"
                disabled={isStartingNewSession}
                onClick={() => executeNewSession('same')}
                className="w-full p-4 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 hover:border-osu-orange/60 rounded-2xl transition-all duration-200 text-left flex items-center gap-4 group cursor-pointer active:scale-[0.98] shadow-md disabled:opacity-50"
              >
                <div className="w-11 h-11 rounded-xl bg-osu-orange/15 border border-osu-orange/30 text-osu-orange flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <UserCheck className="w-5 h-5 text-osu-orange" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-white group-hover:text-osu-orange transition-colors">
                      Same Presenter
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-osu-orange/10 text-osu-orange border border-osu-orange/20">
                      Stay Signed In
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Generates a new student Join Code, resets chat & attendance, but keeps you logged in.
                  </p>
                </div>
              </button>

              {/* Option 2: Different Presenter */}
              <button
                type="button"
                disabled={isStartingNewSession}
                onClick={() => executeNewSession('different')}
                className="w-full p-4 bg-slate-800/80 hover:bg-slate-800 border border-slate-700/60 hover:border-red-500/60 rounded-2xl transition-all duration-200 text-left flex items-center gap-4 group cursor-pointer active:scale-[0.98] shadow-md disabled:opacity-50"
              >
                <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <LogOut className="w-5 h-5 text-red-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-white group-hover:text-red-400 transition-colors">
                      Different Presenter
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-400 border border-red-500/20">
                      Sign Out
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                    Ends session for all students and prompts the next presenter to sign in with their email.
                  </p>
                </div>
              </button>
            </div>

            {isStartingNewSession && (
              <div className="flex items-center justify-center gap-2 pt-2 text-xs text-osu-orange font-bold animate-pulse">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Initializing new session...</span>
              </div>
            )}

            <div className="pt-2">
              <button
                type="button"
                disabled={isStartingNewSession}
                onClick={() => setIsNewSessionModalOpen(false)}
                className="w-full h-10 border border-slate-800 hover:border-slate-700 bg-slate-900/60 hover:bg-slate-800 text-slate-400 hover:text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-all flex items-center justify-center cursor-pointer disabled:opacity-30"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
};
