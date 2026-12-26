import { Check, Copy, QrCode, Wifi, X } from "lucide-react";
import QRCode from "qrcode";
import React, { useEffect, useState } from "react";
import { copyTextCrossBrowser } from "../utils/storage";

interface ServerInfo {
  lanUrl: string;
  localUrl: string;
  primaryIp: string;
  port: number;
  candidates: Array<{ interfaceName: string; address: string; score: number }>;
}

interface ShareModalProps {
  open: boolean;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({ open, onClose }) => {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [selectedUrl, setSelectedUrl] = useState<string>("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch("/api/info")
      .then((r) => r.json() as Promise<ServerInfo>)
      .then((data) => {
        if (cancelled) return;
        setInfo(data);
        const activePort = window.location.port || String(data.port);
        const url = `http://${data.primaryIp}:${activePort}`;
        setSelectedUrl(url);
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedUrl(window.location.origin);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!selectedUrl) return;
    let cancelled = false;
    QRCode.toDataURL(selectedUrl, {
      width: 240,
      margin: 2,
      color: { dark: "#141413", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedUrl]);

  if (!open) return null;

  const activePort = window.location.port || String(info?.port ?? 3000);

  const handleCopy = async () => {
    const ok = await copyTextCrossBrowser(selectedUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-stone-700" />
            <h2 className="text-base font-bold text-stone-900">
              Invite Players on Wi-Fi
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-stone-400 hover:bg-stone-100"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col items-center gap-4">
          <p className="text-xs text-center text-stone-500 flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Scan from any phone or tablet on the same home Wi-Fi.
          </p>

          <div className="p-3 bg-white rounded-2xl border border-stone-200 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for ${selectedUrl}`}
                className="w-48 h-48 block"
              />
            ) : (
              <div className="w-48 h-48 bg-stone-100 animate-pulse rounded-lg" />
            )}
          </div>

          <div className="w-full flex items-center gap-1.5">
            <code className="flex-1 px-3 py-2 rounded-xl bg-stone-100 text-stone-800 text-xs font-mono truncate border border-stone-200">
              {selectedUrl}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold flex items-center gap-1 hover:bg-stone-800 shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {info && info.candidates.length > 1 && (
            <div className="w-full pt-1 border-t border-stone-100">
              <p className="text-[11px] font-semibold text-stone-500 mb-1.5">
                Alternate Network Interfaces
              </p>
              <div className="flex flex-wrap gap-1.5">
                {info.candidates.map((cand) => {
                  const candUrl = `http://${cand.address}:${activePort}`;
                  return (
                    <button
                      key={cand.address}
                      type="button"
                      onClick={() => setSelectedUrl(candUrl)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono border ${
                        selectedUrl === candUrl
                          ? "bg-sky-50 border-sky-400 text-sky-900 font-semibold"
                          : "bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100"
                      }`}
                    >
                      {cand.interfaceName}: {cand.address}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
