import { useEffect } from 'react';
import type { MutableRefObject, RefObject } from 'react';

type ExtendedAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

interface UseAudioVisualizerOptions {
  isMicOn: boolean;
  visualizerCanvasRef: RefObject<HTMLCanvasElement | null>;
  isThinkingRef: MutableRefObject<boolean>;
  isSpeakingRef: MutableRefObject<boolean>;
}

export function useAudioVisualizer({
  isMicOn,
  visualizerCanvasRef,
  isThinkingRef,
  isSpeakingRef,
}: UseAudioVisualizerOptions) {
  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioContext: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let animationFrameId: number | null = null;
    let isActive = true;

    const clearCanvas = () => {
      const canvas = visualizerCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    const initAudio = async () => {
      if (!isMicOn) {
        clearCanvas();
        return;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!isActive) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
          return;
        }

        const AudioContextCtor =
          window.AudioContext || (window as ExtendedAudioWindow).webkitAudioContext;
        if (!AudioContextCtor) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
          return;
        }

        audioContext = new AudioContextCtor();
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 64;

        source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
          if (!isActive) return;
          animationFrameId = requestAnimationFrame(draw);

          if (isThinkingRef.current || isSpeakingRef.current) {
            clearCanvas();
            return;
          }

          const canvas = visualizerCanvasRef.current;
          if (!canvas || !analyser) return;

          const canvasCtx = canvas.getContext('2d');
          if (!canvasCtx) return;

          const WIDTH = canvas.width;
          const HEIGHT = canvas.height;

          analyser.getByteTimeDomainData(dataArray);

          canvasCtx.clearRect(0, 0, WIDTH, HEIGHT);
          canvasCtx.lineWidth = 2;
          canvasCtx.strokeStyle = '#a855f7';
          canvasCtx.beginPath();

          const sliceWidth = (WIDTH * 1.0) / bufferLength;
          let x = 0;

          let maxVal = 0;
          for (let i = 0; i < bufferLength; i++) {
            const v = Math.abs(dataArray[i] / 128.0 - 1);
            if (v > maxVal) maxVal = v;
          }

          const scale = maxVal > 0.8 ? 0.8 / maxVal : 1;

          for (let i = 0; i < bufferLength; i++) {
            const v = dataArray[i] / 128.0;
            const y = HEIGHT / 2 + (v - 1) * scale * HEIGHT;

            if (i === 0) canvasCtx.moveTo(x, y);
            else canvasCtx.lineTo(x, y);

            x += sliceWidth;
          }

          canvasCtx.lineTo(WIDTH, HEIGHT / 2);
          canvasCtx.stroke();
        };

        draw();
      } catch {
        if (stream) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
        }
      }
    };

    void initAudio();

    return () => {
      isActive = false;
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      if (source) source.disconnect();
      if (audioContext && audioContext.state !== 'closed') {
        void audioContext.close().catch(() => {});
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      clearCanvas();
    };
  }, [isMicOn, isSpeakingRef, isThinkingRef, visualizerCanvasRef]);
}
