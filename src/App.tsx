import { GoogleGenAI, LiveConnectConfig, LiveServerMessage } from '@google/genai';
import { Camera, Mic, MicOff, Play, Square, X } from 'lucide-react';
import { useEffect, useRef, useState, FormEvent } from 'react';
import { AudioStreamer } from './lib/audio-streamer';
import { getLiveConfig } from './lib/live-api-config';
import { connectBluesky, postToBluesky, readBlueskyFeed } from './lib/bluesky';

declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export default function App() {
  const [isStarted, setIsStarted] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [status, setStatus] = useState('Tap anywhere to start Visionary');
  const [capturedImage, setCapturedImage] = useState<string | null>(null);

  const [bskyHandle, setBskyHandle] = useState('');
  const [bskyPassword, setBskyPassword] = useState('');
  const [isBskyConnected, setIsBskyConnected] = useState(false);
  const [isConnectingBsky, setIsConnectingBsky] = useState(false);
  const [bskyError, setBskyError] = useState('');

  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyError, setApiKeyError] = useState<string | null>(null);
  const [isCheckingApiKey, setIsCheckingApiKey] = useState(true);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sessionRef = useRef<any>(null);
  const streamerRef = useRef<AudioStreamer | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const isMutedRef = useRef(false);
  const isConnectedRef = useRef(false);
  const capturedImageRef = useRef<string | null>(null);
  const isBskyConnectedRef = useRef(false);

  useEffect(() => {
    isBskyConnectedRef.current = isBskyConnected;
  }, [isBskyConnected]);

  useEffect(() => {
    const checkApiKey = async () => {
      try {
        if (window.aistudio) {
          const hasKey = await window.aistudio.hasSelectedApiKey();
          setHasApiKey(hasKey);
        } else {
          setHasApiKey(true);
        }
      } catch (e) {
        console.error('Error checking API key:', e);
        setHasApiKey(true);
      } finally {
        setIsCheckingApiKey(false);
      }
    };
    checkApiKey();
  }, []);

  const handleSelectApiKey = async () => {
    try {
      if (window.aistudio) {
        await window.aistudio.openSelectKey();
        setHasApiKey(true);
      }
    } catch (e) {
      console.error('Error selecting API key:', e);
    }
  };

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    isConnectedRef.current = isConnected;
  }, [isConnected]);

  const handleConnectBluesky = async (e: FormEvent) => {
    e.preventDefault();
    setIsConnectingBsky(true);
    setBskyError('');
    try {
      await connectBluesky(bskyHandle, bskyPassword);
      setIsBskyConnected(true);
      setBskyPassword(''); // clear password from state
    } catch (err) {
      setBskyError('Failed to connect. Check your handle and app password.');
    } finally {
      setIsConnectingBsky(false);
    }
  };

  const startCamera = async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: { ideal: 'environment' }, 
          width: { ideal: 640 }, 
          height: { ideal: 480 } 
        },
      });
      if (!sessionRef.current) {
        // Session was stopped while we were getting camera permissions
        stream.getTracks().forEach(track => track.stop());
        return false;
      }

      setIsCameraOn(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await new Promise<void>((resolve) => {
          if (!videoRef.current) return resolve();
          videoRef.current.onloadeddata = () => {
            resolve();
          };
        });
      }
      
      // Wait until we successfully send the first frame
      let frameSent = false;
      for (let i = 0; i < 10; i++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        if (sendVideoFrame()) {
          frameSent = true;
          break;
        }
      }
      
      if (!frameSent) {
        console.warn('Failed to send initial video frame');
      }
      
      if (!frameIntervalRef.current) {
        frameIntervalRef.current = window.setInterval(() => {
          sendVideoFrame();
        }, 1000);
      }
      return true;
    } catch (error) {
      console.error('Error starting camera:', error);
      setStatus(`Could not access camera: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  const stopCamera = () => {
    if (frameIntervalRef.current) {
      clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
  };

  const startVisionary = async () => {
    try {
      setIsStarted(true);
      setStatus('Requesting permissions...');

      // 1. Setup Audio Streamer IMMEDIATELY during user gesture to prevent AudioContext suspension
      const newStreamer = new AudioStreamer((base64Audio) => {
        if (sessionRef.current && !isMutedRef.current && isConnectedRef.current) {
          sessionRef.current.sendRealtimeInput({
            media: {
              mimeType: 'audio/pcm;rate=16000',
              data: base64Audio,
            }
          });
        }
      });
      streamerRef.current = newStreamer;

      // Request camera permission upfront during user gesture to prevent browser blocking it later
      try {
        const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
        tempStream.getTracks().forEach(track => track.stop());
      } catch (e) {
        console.warn('Camera permission not granted upfront:', e);
        // We don't throw here, as they might just want to use voice
      }

      setStatus('Starting microphone...');

      await newStreamer.startRecording();
      
      if (streamerRef.current !== newStreamer) {
        // stopVisionary or another startVisionary was called
        return;
      }

      // 2. Connect to Gemini Live API
      setStatus('Connecting to Gemini...');
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      let connectionFailed = false;
      let connectionError: Error | null = null;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        config: getLiveConfig(),
        callbacks: {
          onopen: () => {
            console.log('Session opened successfully');
            isConnectedRef.current = true;
            setIsConnected(true);
            setStatus('Visionary is listening. Talk to me!');
          },
          onmessage: async (message: LiveServerMessage) => {
            const serverContent = message.serverContent;
            if (serverContent) {
              // Handle Audio Output
              const modelTurn = serverContent.modelTurn;
              if (modelTurn && modelTurn.parts) {
                for (const part of modelTurn.parts) {
                  if (part.inlineData && part.inlineData.data) {
                    newStreamer.playAudio(part.inlineData.data);
                  }
                }
              }

              // Handle Interruption
              if (serverContent.interrupted) {
                newStreamer.stopPlayback();
              }
            }

            // Handle Tool Calls (Function Calling)
            if (message.toolCall) {
              handleToolCall(message.toolCall, sessionRef.current);
            }
          },
          onclose: (event) => {
            console.log('Session closed', event);
            if (!isConnectedRef.current) {
              connectionFailed = true;
            }
            stopVisionary();
          },
          onerror: (error) => {
            console.error('Session error:', error);
            if (!isConnectedRef.current) {
              connectionFailed = true;
              connectionError = error instanceof Error ? error : new Error(String(error));
            }
            stopVisionary('Connection error. Please restart.');
          }
        }
      });

      let timeoutId: number;
      let intervalId: number;

      const session = await Promise.race([
        sessionPromise.then(s => {
          clearTimeout(timeoutId);
          clearInterval(intervalId);
          return s;
        }).catch(e => {
          clearTimeout(timeoutId);
          clearInterval(intervalId);
          throw e;
        }),
        new Promise<any>((_, reject) => {
          intervalId = window.setInterval(() => {
            if (connectionFailed) {
              clearInterval(intervalId);
              clearTimeout(timeoutId);
              reject(connectionError || new Error('Connection failed before opening.'));
            }
          }, 100);
          timeoutId = window.setTimeout(() => {
            clearInterval(intervalId);
            reject(new Error('Connection to Gemini timed out. Please check your network and try again.'));
          }, 15000);
        })
      ]);
      
      // If stopVisionary or another startVisionary was called while we were connecting
      if (streamerRef.current !== newStreamer) {
        try {
          session.close();
        } catch (e) {
          console.error('Error closing leaked session:', e);
        }
      } else {
        sessionRef.current = session;
      }

    } catch (error) {
      console.error('Failed to start:', error);
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      if (errorMessage.includes('Requested entity was not found') || errorMessage.includes('The caller does not have permission') || errorMessage.includes('API key not valid')) {
        setHasApiKey(false);
        setApiKeyError('The selected API key is invalid or does not have permission for the required Gemini model. Please select a different key from a paid Google Cloud project.');
        stopVisionary('API Key error. Please select a valid API key.');
      } else {
        stopVisionary(errorMessage || 'Error connecting to Gemini. Please try again.');
      }
    }
  };

  const sendVideoFrame = () => {
    if (!videoRef.current || !canvasRef.current || !sessionRef.current || !isConnectedRef.current) return false;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    if (video.videoWidth === 0) return false;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const base64Image = canvas.toDataURL('image/jpeg', 0.8).split(',')[1];

    sessionRef.current.sendRealtimeInput({
      media: {
        mimeType: 'image/jpeg',
        data: base64Image,
      }
    });
    return true;
  };

  const handleToolCall = async (toolCall: any, session: any) => {
    const functionCalls = toolCall.functionCalls;
    if (!functionCalls) return;

    const responses = [];

    for (const call of functionCalls) {
      if (call.name === 'enableCamera') {
        setStatus('Starting camera...');
        const success = await startCamera();
        if (success) {
          setStatus('Camera is on!');
          responses.push({
            id: call.id,
            name: call.name,
            response: { result: 'Camera enabled successfully. The video feed is starting now. Please wait for the image frames to arrive in the stream. If the user asks what you see right now, tell them honestly that you are waiting for the camera to activate.' }
          });
        } else {
          responses.push({
            id: call.id,
            name: call.name,
            response: { error: 'Failed to enable camera. The user may have denied permission or the browser blocked it.' }
          });
        }
      } else if (call.name === 'disableCamera') {
        setStatus('Stopping camera...');
        stopCamera();
        setStatus('Camera is off!');
        responses.push({
          id: call.id,
          name: call.name,
          response: { result: 'Camera disabled successfully.' }
        });
      } else if (call.name === 'endSession') {
        setStatus('Goodbye!');
        responses.push({
          id: call.id,
          name: call.name,
          response: { result: 'Session ended successfully.' }
        });
        setTimeout(() => {
          stopVisionary();
        }, 3000);
      } else if (call.name === 'takePhoto') {
        setStatus('Taking photo...');
        // Capture high res frame
        if (canvasRef.current && videoRef.current) {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          
          if (video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            setCapturedImage(dataUrl);
            capturedImageRef.current = dataUrl;
            setStatus('Photo captured!');
            
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: 'Photo captured successfully and displayed to the user. You MUST now ask the user what caption they would like to use for the post, or what they want to do next.' }
            });
          } else {
            responses.push({
              id: call.id,
              name: call.name,
              response: { error: 'Camera not ready or video width is 0.' }
            });
          }
        }
      } else if (call.name === 'generateImage') {
        setStatus('Generating image...');
        try {
          const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
          const response = await ai.models.generateContent({
            model: 'gemini-3.1-flash-image-preview',
            contents: call.args.prompt,
          });
          
          let generatedUrl = null;
          for (const part of response.candidates?.[0]?.content?.parts || []) {
            if (part.inlineData) {
              generatedUrl = `data:image/png;base64,${part.inlineData.data}`;
              break;
            }
          }
          
          if (generatedUrl) {
            setCapturedImage(generatedUrl);
            capturedImageRef.current = generatedUrl;
            setStatus('Image generated!');
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: 'Image generated successfully and displayed to the user.' }
            });
          }
        } catch (e) {
          console.error(e);
          responses.push({
            id: call.id,
            name: call.name,
            response: { error: 'Failed to generate image.' }
          });
        }
      } else if (call.name === 'postToBluesky') {
        if (!isBskyConnectedRef.current) {
          responses.push({
            id: call.id,
            name: call.name,
            response: { error: 'User is not connected to Bluesky. Tell them to connect their account on the home screen first.' }
          });
        } else {
          setStatus('Posting to Bluesky...');
          try {
            const { text, includeLastPhoto } = call.args;
            const imageToPost = includeLastPhoto ? capturedImageRef.current : null;
            await postToBluesky(text || '', imageToPost);
            setStatus('Posted to Bluesky!');
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: 'Successfully posted to Bluesky. You MUST now tell the user that the post was successful.' }
            });
          } catch (e) {
            console.error(e);
            responses.push({
              id: call.id,
              name: call.name,
              response: { error: 'Failed to post to Bluesky.' }
            });
          }
        }
      } else if (call.name === 'readBlueskyFeed') {
        if (!isBskyConnectedRef.current) {
          responses.push({
            id: call.id,
            name: call.name,
            response: { error: 'User is not connected to Bluesky. Tell them to connect their account on the home screen first.' }
          });
        } else {
          setStatus('Reading Bluesky feed...');
          try {
            const feedText = await readBlueskyFeed();
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: feedText + '\n\nYou MUST now read these posts to the user.' }
            });
          } catch (e) {
            console.error(e);
            responses.push({
              id: call.id,
              name: call.name,
              response: { error: 'Failed to read Bluesky feed.' }
            });
          }
        }
      }
    }

    if (responses.length > 0) {
      try {
        session.sendToolResponse({ functionResponses: responses });
      } catch (e) {
        console.error('Error sending tool response:', e);
      }
    }
  };

  const stopVisionary = (reason?: string | any) => {
    if (frameIntervalRef.current) {
      clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (streamerRef.current) {
      streamerRef.current.stopRecording();
      streamerRef.current = null;
    }
    if (sessionRef.current) {
      // Close session
      try {
        sessionRef.current.close();
      } catch (e) {
        console.error('Error closing session:', e);
      }
      sessionRef.current = null;
    }
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraOn(false);
    setIsStarted(false);
    isConnectedRef.current = false;
    setIsConnected(false);
    
    const statusMessage = typeof reason === 'string' ? reason : 'Tap anywhere to start Visionary';
    setStatus(statusMessage);
  };

  if (!hasApiKey && !isCheckingApiKey) {
    return (
      <div className="min-h-screen bg-surface text-on-surface flex flex-col items-center justify-center font-plain p-4 text-center">
        <h1 className="text-4xl font-brand font-bold mb-6 text-primary">API Key Required</h1>
        <p className="text-xl opacity-80 mb-8 max-w-lg text-on-surface-variant">
          Visionary uses advanced Gemini models that require your own API key from a paid Google Cloud project.
        </p>
        
        {apiKeyError && (
          <div className="bg-error-container text-on-error-container p-4 rounded-xl mb-8 max-w-lg border border-error/20">
            <p className="font-medium">{apiKeyError}</p>
          </div>
        )}

        <button 
          onClick={handleSelectApiKey}
          className="bg-primary text-on-primary px-8 py-4 rounded-full font-bold text-xl hover:bg-primary/90 transition mb-6 shadow-md"
        >
          Select API Key
        </button>
        <a 
          href="https://ai.google.dev/gemini-api/docs/billing" 
          target="_blank" 
          rel="noopener noreferrer"
          className="text-secondary hover:text-primary underline font-medium"
        >
          Learn more about Gemini API billing
        </a>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col items-center justify-center font-plain relative">
      
      {/* Hidden elements for processing */}
      <canvas ref={canvasRef} className="hidden" />

      <div className={isStarted ? "w-full max-w-2xl flex flex-col items-center p-6 space-y-8 z-10 pb-32" : "hidden"}>
        <div className="text-center space-y-4">
          <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-primary-container animate-pulse shadow-sm">
            <Mic className="w-12 h-12 text-primary" />
          </div>
          <h2 className="text-3xl font-brand font-semibold text-on-surface">{status}</h2>
        </div>

        <div className={`relative w-full aspect-[3/4] sm:aspect-video max-w-2xl mx-auto mt-4 rounded-3xl overflow-hidden bg-surface-container-highest shadow-xl border border-outline-variant ${(isCameraOn || capturedImage) ? 'block' : 'hidden'}`}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 ${isCameraOn ? 'opacity-100' : 'opacity-0'} ${capturedImage ? 'blur-xl scale-110 brightness-50' : ''}`}
          />

          {capturedImage && (
            <div className="absolute inset-0 z-10 flex items-center justify-center p-4 animate-in fade-in zoom-in duration-300">
              <div className="relative w-full h-full rounded-2xl overflow-hidden shadow-2xl border border-outline-variant bg-surface-container/80 backdrop-blur-sm">
                <img
                  src={capturedImage}
                  alt="Captured or generated"
                  className="w-full h-full object-contain"
                  referrerPolicy="no-referrer"
                />
                <button
                  onClick={() => {
                    setCapturedImage(null);
                    capturedImageRef.current = null;
                  }}
                  className="absolute top-4 right-4 p-3 bg-surface-container-highest/80 hover:bg-surface-variant rounded-full text-on-surface backdrop-blur-md transition-colors shadow-sm"
                  aria-label="Clear photo"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
          )}

          {isCameraOn && !capturedImage && (
            <div className="absolute top-4 right-4 bg-error/90 backdrop-blur-md text-on-error text-xs font-bold px-3 py-1.5 rounded-full animate-pulse flex items-center gap-2 shadow-lg">
              <div className="w-2 h-2 bg-on-error rounded-full"></div>
              LIVE
            </div>
          )}
        </div>

        <div className="fixed bottom-12 flex gap-6 z-20" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <button
            onClick={() => setIsMuted(!isMuted)}
            className={`p-6 rounded-full transition shadow-md border ${isMuted ? 'bg-error-container border-error text-error hover:bg-error/20' : 'bg-surface-container-high border-outline-variant text-on-surface hover:bg-surface-container-highest'}`}
            aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
          >
            {isMuted ? <MicOff className="w-8 h-8" /> : <Mic className="w-8 h-8" />}
          </button>
          
          <button
            onClick={stopVisionary}
            className="p-6 rounded-full bg-error hover:bg-error/90 transition shadow-md text-on-error"
            aria-label="Stop Visionary"
          >
            <Square className="w-8 h-8 fill-current" />
          </button>
        </div>
      </div>

      {!isStarted && (
        <div className="w-full h-screen flex flex-col items-center justify-center bg-surface absolute inset-0 z-30">
          <div className="flex flex-col items-center justify-center w-full h-full p-4 overflow-y-auto relative">
            <button 
              onClick={startVisionary}
              className="flex flex-col items-center justify-center hover:bg-surface-container-highest transition-colors cursor-pointer w-full max-w-md rounded-3xl p-6 mb-6 mt-4 group"
              aria-label="Start Visionary Assistant"
            >
              <h1 className="text-4xl font-brand font-bold text-center px-4 leading-tight text-on-surface">
                {status}
              </h1>
              <p className="text-lg mt-4 text-on-surface-variant text-center">
                I will help you see, read, and post to the world.
              </p>
            </button>

            <div className="w-full max-w-md bg-surface-container p-6 rounded-2xl border border-outline-variant shadow-sm">
              <h3 className="text-xl font-brand font-bold mb-4 text-on-surface">Connect Social Media</h3>
              {isBskyConnected ? (
                <div className="text-primary font-semibold flex items-center gap-2 bg-primary-container/50 p-3 rounded-lg">
                  <div className="w-3 h-3 rounded-full bg-primary"></div>
                  Connected to Bluesky
                </div>
              ) : (
                <form onSubmit={handleConnectBluesky} className="space-y-4">
                  <p className="text-sm text-on-surface-variant">Connect your Bluesky account to post photos and read your feed. Use an App Password, not your main password.</p>
                  <input 
                    type="text" 
                    placeholder="Handle (e.g. user.bsky.social)" 
                    value={bskyHandle}
                    onChange={(e) => setBskyHandle(e.target.value)}
                    className="w-full p-3 rounded-lg bg-surface-variant text-on-surface placeholder-outline border border-outline focus:outline-none focus:border-primary transition-colors"
                    required
                  />
                  <input 
                    type="password" 
                    placeholder="App Password" 
                    value={bskyPassword}
                    onChange={(e) => setBskyPassword(e.target.value)}
                    className="w-full p-3 rounded-lg bg-surface-variant text-on-surface placeholder-outline border border-outline focus:outline-none focus:border-primary transition-colors"
                    required
                  />
                  {bskyError && <p className="text-error text-sm font-medium">{bskyError}</p>}
                  <button 
                    type="submit" 
                    disabled={isConnectingBsky}
                    className="w-full bg-primary text-on-primary font-bold py-3 rounded-lg hover:bg-primary/90 transition disabled:opacity-50 shadow-sm"
                  >
                    {isConnectingBsky ? 'Connecting...' : 'Connect Bluesky'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
