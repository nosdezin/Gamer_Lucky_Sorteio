"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AccountDeletionForm } from "@/components/account-deletion-form";
import { LoadingOverlay } from "@/components/loading-overlay";

type ProfileData = {
  name: string;
  email: string;
  instagramHandle: string | null;
  xHandle: string | null;
  avatarUrl: string | null;
  avatarImageId: string | null;
};

export function ProfileForm({ profile, onboarding = false }: { profile: ProfileData; onboarding?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [values, setValues] = useState({
    name: profile.name,
    instagramHandle: profile.instagramHandle ?? "",
    xHandle: profile.xHandle ?? "",
  });
  const [savedProfile, setSavedProfile] = useState(profile);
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
    if (!values.instagramHandle.trim() && !values.xHandle.trim()) {
      setError("Preencha pelo menos seu Instagram ou sua conta do X para continuar.");
      return;
    }

    setBusy(true);
    const target = event.currentTarget;
    const data = new FormData(target);
    data.set("name", values.name);
    if (removeAvatar) data.append("removeAvatar", "true");
    try {
      const response = await fetch("/api/profile", { method: "PUT", body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Não foi possível salvar o perfil.");

      const updatedProfile = result.user as ProfileData;
      setSavedProfile(updatedProfile);
      setValues({
        name: updatedProfile.name,
        instagramHandle: updatedProfile.instagramHandle ?? "",
        xHandle: updatedProfile.xHandle ?? "",
      });
      target.reset();
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
      setPreviewUrl(null);
      setRemoveAvatar(false);
      setSaved(true);
      startTransition(() => {
        if (onboarding) router.push("/dashboard");
        else router.refresh();
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o perfil.");
    } finally {
      setBusy(false);
    }
  }

  const currentImage = savedProfile.avatarImageId ? `/api/images/${savedProfile.avatarImageId}` : savedProfile.avatarUrl;
  const isLoading = busy || isPending;

  return (
    <>
      {isLoading && <LoadingOverlay label={onboarding ? "Finalizando seu perfil..." : "Salvando suas alterações..."} />}
      <form className={`form-stack profile-form${onboarding ? " profile-form-onboarding" : ""}`} onSubmit={save}>
        {!onboarding && (
          <>
            <div className="profile-upload-row">
              {previewUrl || (!removeAvatar && currentImage) ? (
                <Image src={previewUrl ?? currentImage!} alt="Prévia do avatar" width={96} height={96} unoptimized className="profile-upload-preview" />
              ) : (
                <span className="profile-upload-preview profile-initial">{values.name.trim().charAt(0).toUpperCase()}</span>
              )}
              <div className="profile-upload-actions">
                <label>Foto do avatar<input ref={avatarInputRef} name="avatar" type="file" accept="image/png,image/jpeg,image/webp" onChange={selectAvatar} /></label>
                {!removeAvatar && (currentImage || previewUrl) && <button className="text-link remove-image-button" type="button" onClick={() => { setRemoveAvatar(true); setPreviewUrl(null); if (previewRef.current) URL.revokeObjectURL(previewRef.current); previewRef.current = null; if (avatarInputRef.current) avatarInputRef.current.value = ""; }}>Remover foto</button>}
              </div>
            </div>
            <label>Nome completo<input name="name" autoComplete="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} required minLength={2} maxLength={80} /></label>
            <label>E-mail<input value={savedProfile.email} readOnly disabled /></label>
          </>
        )}
        {onboarding && (
          <>
            <input type="hidden" name="name" value={values.name} />
            <div className="profile-onboarding-message">
              <span className="onboarding-icon" aria-hidden="true">✦</span>
              <p className="eyebrow">ÚLTIMO PASSO</p>
              <h2>Complete seu perfil</h2>
              <p>Para participar dos sorteios, informe pelo menos seu Instagram ou sua conta do X. Você pode adicionar os dois.</p>
            </div>
          </>
        )}
        <label>Instagram<input name="instagramHandle" autoComplete="off" value={values.instagramHandle} onChange={(event) => setValues({ ...values, instagramHandle: event.target.value })} maxLength={31} placeholder="@seuusuario" /></label>
        <label>Conta do X (Twitter)<input name="xHandle" autoComplete="off" value={values.xHandle} onChange={(event) => setValues({ ...values, xHandle: event.target.value })} maxLength={16} placeholder="@seuusuario" /></label>
        <small>{onboarding ? "Os campos são opcionais individualmente, mas pelo menos um deve ser preenchido para continuar." : "Mantenha pelo menos um dos contatos preenchido."}{!onboarding && " PNG, JPG ou WebP no avatar, até 2 MB."}</small>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="profile-saved" role="status">Perfil atualizado.</p>}
        <button className="button button-primary button-wide" disabled={isLoading}>{isLoading ? "Salvando..." : onboarding ? "Continuar" : "Salvar perfil"}</button>
      </form>
      {!onboarding && <AccountDeletionForm />}
    </>
  );
}
