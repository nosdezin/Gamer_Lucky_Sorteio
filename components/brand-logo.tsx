export function BrandLogo() {
  return (
    <span className="brand-lockup">
      <svg className="brand-mark" viewBox="0 0 48 48" role="img" aria-label="Gamer Lucky">
        <path d="M14.4 18.5h19.2c4.1 0 7.5 3.1 8 7.2l1.1 8.5a5 5 0 0 1-8.3 4.2l-5.3-4.7H18.9l-5.3 4.7a5 5 0 0 1-8.3-4.2l1.1-8.5a8.1 8.1 0 0 1 8-7.2Z" fill="currentColor" />
        <path d="M14.7 24v8m-4-4h8" stroke="#17142b" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="33.4" cy="27.1" r="1.7" fill="#17142b" />
        <circle cx="37.2" cy="31" r="1.7" fill="#17142b" />
        <path d="m31 8 1.8 4.4 4.7 1.6-4.7 1.7L31 20l-1.7-4.3-4.6-1.7 4.6-1.6L31 8Z" fill="#c7ff4b" />
      </svg>
      <span className="brand-wordmark">Gamer<span>Lucky</span></span>
    </span>
  );
}
