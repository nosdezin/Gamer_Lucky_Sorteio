"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function SyncPayPixPayment({ pixCode }: { pixCode: string }) {
  const [qrCode, setQrCode] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(pixCode, { errorCorrectionLevel: "M", margin: 2, width: 240 })
      .then((dataUrl) => {
        if (active) setQrCode(dataUrl);
      })
      .catch(() => {
        if (active) setError("Não foi possível gerar o QR Code. Use o código Pix abaixo.");
      });
    return () => { active = false; };
  }, [pixCode]);

  async function copyPixCode() {
    setError("");
    setCopyMessage("");
    try {
      await navigator.clipboard.writeText(pixCode);
      setCopyMessage("Código Pix copiado.");
    } catch {
      setError("Não foi possível copiar. Selecione e copie o código Pix manualmente.");
    }
  }

  return <section className="syncpay-pix" aria-label="Pagamento Pix">
    <p className="auth-muted">Escaneie o QR Code com o app do seu banco ou copie o código Pix. A confirmação chega automaticamente.</p>
    {qrCode
      ? <Image className="syncpay-pix-qr" src={qrCode} alt="QR Code Pix" width={240} height={240} unoptimized />
      : <div className="syncpay-pix-qr-placeholder" role="status">Gerando QR Code...</div>}
    <label className="pix-copy">
      Código Pix copia e cola
      <textarea readOnly value={pixCode} rows={4} onFocus={(event) => event.currentTarget.select()} />
    </label>
    <button className="button button-primary button-wide" type="button" onClick={copyPixCode}>Copiar código Pix</button>
    {copyMessage && <p className="success-message" role="status">{copyMessage}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
