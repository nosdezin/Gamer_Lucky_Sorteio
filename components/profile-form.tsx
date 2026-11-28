"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function ProfileForm({
  profile,
}: {
  profile: { name: string; email: string; phone: string | null; avatarUrl: string | null; avatarImageId: string | null };
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const previewRef = useRef<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  function selectAvatar(event: ChangeEvent<HTMLInputElement>) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const file = event.target.files?.[0];
    previewRef.current = file ? URL.createObjectURL(file) : null;
    setPreviewUrl(previewRef.current);
    setRemoveAvatar(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaved(false);
    setBusy(true);
    const target = event.currentTarget;
    const data = new FormData(target);
    if (removeAvatar) data.append("removeAvatar", "true");
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        body: data,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível salvar o perfil.");
      target.reset();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
      setPreviewUrl(null);
      setRemoveAvatar(false);
      setSaved(true);
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  const currentImage = profile.avatarImageId ? `/api/images/${profile.avatarImageId}` : profile.avatarUrl;

  return (
    <form className="form-stack profile-form" onSubmit={save}>
      <div className="profile-upload-row">
        {previewUrl || (!removeAvatar && currentImage) ? (
          <Image
            src={previewUrl ?? currentImage!}
            alt="Prévia do avatar"
            width={96}
            height={96}
            unoptimized
            className="profile-upload-preview"
          />
        ) : (
          <span className="profile-upload-preview profile-initial">{profile.name.trim().charAt(0).toUpperCase()}</span>
        )}
        <div className="profile-upload-actions">
          <label>Foto do avatar<input ref={avatarInputRef} name="avatar" type="file" accept="image/png,image/jpeg,image/webp" onChange={selectAvatar} /></label>
          {!removeAvatar && (currentImage || previewUrl) && <button className="text-link remove-image-button" type="button" onClick={() => { setRemoveAvatar(true); setPreviewUrl(null); if (previewRef.current) URL.revokeObjectURL(previewRef.current); previewRef.current = null; if (avatarInputRef.current) avatarInputRef.current.value = ""; }}>Remover foto</button>}
        </div>
      </div>
      <label>Nome completo<input name="name" autoComplete="name" defaultValue={profile.name} required minLength={2} maxLength={80} /></label>
      <label>E-mail<input value={profile.email} readOnly disabled /></label>
      <label>Telefone / WhatsApp<input name="phone" type="tel" autoComplete="tel" defaultValue={profile.phone ?? ""} maxLength={24} placeholder="+55 (11) 99999-9999" /></label>
      <small>PNG, JPG ou WebP, até 2 MB. O avatar é privado e só aparece para você.</small>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="profile-saved" role="status">Perfil atualizado.</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Salvando..." : "Salvar perfil"}</button>
    </form>
  );
}
