/* The browser's own speech recognition, as one way to fill a text box. It only
 * ever hands text to the caller, who shows it for checking before using it. */
import { useEffect, useRef, useState } from 'react';

export type SpeechState = 'idle' | 'listening' | 'unsupported' | 'error';

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}
declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }
}

export const speechMessages = {
  unsupported: 'Voice input uses browser-native speech recognition when available. It is not available here, so type it instead.',
  listening: 'Listening through browser-native speech recognition.',
  captured: 'Voice captured by the browser. Check the sentence before you go on.',
  failed: 'Speech capture did not complete. Type it instead, or try the browser microphone again.',
  blocked: 'Speech capture is unavailable in this browser. Type it instead.',
};

export function useSpeechInput(onTranscript: (transcript: string) => void, onMessage: (message: string) => void) {
  const [state, setState] = useState<SpeechState>('idle');
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  // Whatever is heard after the field has gone is dropped.
  useEffect(() => () => {
    const current = recognition.current;
    if (!current) return;
    current.onresult = current.onerror = current.onend = null;
    current.stop();
  }, []);

  const start = () => {
    if (state === 'listening') { recognition.current?.stop(); return; }
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setState('unsupported');
      onMessage(speechMessages.unsupported);
      return;
    }
    try {
      const next = new Recognition();
      recognition.current = next;
      next.continuous = false;
      next.interimResults = false;
      next.lang = 'en-US';
      next.onresult = event => {
        const transcript = event.results[0]?.[0]?.transcript?.trim();
        if (transcript) {
          onTranscript(transcript);
          onMessage(speechMessages.captured);
        }
      };
      next.onerror = () => {
        setState('error');
        onMessage(speechMessages.failed);
      };
      next.onend = () => setState(current => current === 'listening' ? 'idle' : current);
      next.start();
      setState('listening');
      onMessage(speechMessages.listening);
    } catch (error) {
      console.warn('Speech input failed to start.', error);
      setState('error');
      onMessage(speechMessages.blocked);
    }
  };

  return { state, start };
}
