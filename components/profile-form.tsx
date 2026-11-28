"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function ProfileForm({
  profile,
  onboarding = false,
}: {
  profile: { name: string; email: string; instagramHandle: string | null; xHandle: string | null; avatarUrl: string | null; avatarImageId: string | null };
  onboarding?: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const showOnboarding = onboarding;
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
      if (onboarding) router.push("/dashboard");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  const currentImage = profile.avatarImageId ? `/api/images/${profile.avatarImageId}` : profile.avatarUrl;

  return (
    <>
    {showOnboarding && (
      <div className="onboarding-overlay" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
        <div className="onboarding-modal">
          <span className="onboarding-icon">✦</span>
          <p className="eyebrow">ÚLTIMO PASSO</p>
          <h2 id="onboarding-title">Complete seu perfil</h2>
          <p>Para participar de sorteios, preencha pelo menos seu Instagram ou sua conta do X.</p>
        </div>
      </div>
    )}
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
      <label>Instagram<input name="instagramHandle" autoComplete="off" defaultValue={profile.instagramHandle ?? ""} maxLength={31} placeholder="@seuusuario" /></label>
      <label>Conta do X (Twitter)<input name="xHandle" autoComplete="off" defaultValue={profile.xHandle ?? ""} maxLength={16} placeholder="@seuusuario" /></label>
      <small>Preencha pelo menos um dos dois. PNG, JPG ou WebP no avatar, até 2 MB.</small>
      {error && <p className="form-error" role="alert">{error}</p>}
      {saved && <p className="profile-saved" role="status">Perfil atualizado.</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Salvando..." : "Salvar perfil"}</button>
    </form>
    </>
  );
}
