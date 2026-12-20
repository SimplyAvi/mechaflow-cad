/* The computer's camera: a webcam, or a phone the system offers as one. Frames are read into memory
 * as they are asked for; nothing is recorded, saved or sent anywhere. */

import { LONGEST_PX } from './client';
import type { Shot } from './guide';
import type { Photo } from './vision';

export interface CameraChoice { id: string; label: string }

export interface Feed {
  cameras: CameraChoice[];
  /** The camera in use. */
  cameraId: string;
  /** Shows the picture in a video element. */
  attach(video: HTMLVideoElement): void;
  /** The picture now, its longer side no more than `longest`, or null while there is none yet. With no limit it is the photo to keep. */
  frame(longest?: number): Photo | null;
  /** False once the camera has gone: unplugged, or a phone taken back. */
  live(): boolean;
  /** Told which photo is being taken each time a frame has been read and its instruction shown. Only a simulated phone, which moves itself, listens. */
  follow?(shot: Shot): void;
  stop(): void;
}

export type OpenFeed = (cameraId?: string) => Promise<Feed>;

/** Why a camera could not be opened, in words. */
function refusal(cause: unknown): Error {
  const name = cause instanceof Error || cause instanceof DOMException ? cause.name : '';
  return Error(name === 'NotAllowedError' || name === 'SecurityError' ? 'The camera is blocked. Allow MechaFlow to use it in the browser’s or the computer’s settings, then try again.'
    : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'No camera was found. Connect one, or bring the phone near the computer, then try again.'
    : name === 'NotReadableError' ? 'The camera is in use by another app. Close that app, then try again.'
    : 'The camera could not be started.');
}

export const openFeed: OpenFeed = async cameraId => {
  const devices = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
  if (!devices?.getUserMedia) throw Error('This browser cannot use a camera here.');
  let stream: MediaStream;
  try {
    // As fine a picture as the camera gives: the edges of the arm are read from it.
    const size = { width: { ideal: 3840 }, height: { ideal: 2880 } };
    stream = await devices.getUserMedia({ audio: false, video: cameraId ? { ...size, deviceId: { exact: cameraId } } : { ...size, facingMode: 'environment' } });
  } catch (cause) {
    throw refusal(cause);
  }
  const track = stream.getVideoTracks()[0]!;
  // Names are only given once a camera has been allowed.
  const found = await devices.enumerateDevices().catch(() => []);
  const cameras = found.filter(device => device.kind === 'videoinput').map((device, i) => ({ id: device.deviceId, label: device.label || `Camera ${i + 1}` }));
  let video: HTMLVideoElement | null = null;
  const canvas = document.createElement('canvas');
  return {
    cameras,
    cameraId: track.getSettings().deviceId ?? cameraId ?? '',
    attach(element) {
      video = element;
      element.srcObject = stream;
      void element.play()?.catch(() => {});
    },
    frame(longest = LONGEST_PX) {
      if (!video?.videoWidth || !video.videoHeight) return null;
      const shrink = Math.min(1, longest / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.round(video.videoWidth * shrink), height = Math.round(video.videoHeight * shrink);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(video, 0, 0, width, height);
      return { width, height, data: context.getImageData(0, 0, width, height).data };
    },
    live: () => track.readyState === 'live',
    stop() {
      stream.getTracks().forEach(item => item.stop());
      if (video) video.srcObject = null;
    },
  };
};
