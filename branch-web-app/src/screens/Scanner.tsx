import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { errText } from '../api';

/** Reads the customer number (CB-000123) from the QR with the phone's camera. Works in Chrome and Safari; the page must be on https or localhost. */
export default function Scanner({ onCode, onClose }: { onCode: (number: string) => Promise<void>; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  const done = useRef(onCode);
  done.current = onCode;
  useEffect(() => {
    let stop = false, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout>;
    const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!;
    const again = (ms = 150) => { if (!stop) timer = setTimeout(look, ms); };
    const look = async () => {
      const v = video.current;
      if (stop || !v) return;
      if (v.readyState < 2 || !v.videoWidth) return again();
      const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
      g.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = g.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data.trim().toUpperCase();
      if (!code) return again();
      if (!/^CB-\d{6}$/.test(code)) { setProblem('This is not a Cyan Bay customer QR.'); return again(500); }
      try { await done.current(code); } catch (e) { if (!stop) { setProblem(errText(e)); again(2000); } }
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setProblem('The camera only works on a secure (https) address. Search for the customer instead.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stop) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
        look();
      } catch { if (!stop) setProblem('The camera did not open. Allow it for this site in the browser, or search for the customer instead.'); }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return createPortal(
    <div className="scan" role="dialog" aria-modal="true" aria-label="Scan customer QR">
      <div className="scan-top"><span className="h18">Scan customer QR</span><button onClick={onClose} aria-label="Close scanner">×</button></div>
      <div className="scan-mid">
        <div className="scan-box"><video ref={video} muted playsInline /><i className="tl" /><i className="tr" /><i className="bl" /><i className="br" /><span className="scan-line" /></div>
        <span className={'scan-text' + (problem ? ' bad' : '')} role={problem ? 'alert' : undefined}>{problem || "Point the camera at the QR code on the customer's card or app."}</span>
      </div>
      <div className="scan-foot"><button onClick={onClose}>Cancel</button></div>
    </div>,
    document.querySelector('.app')!,
  );
}
