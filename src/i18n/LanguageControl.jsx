import { useEffect, useRef, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import { getEnabledLanguages, getLanguage, getUiStrings } from "./languages";

/* Registry-driven language selector for the lesson Navigation Panel.
 * Renders immediately after the Go control and stays available during
 * Assessment Sessions (when Go is not rendered). */
export default function LanguageControl({ effectiveLang, isFallback }) {
  const { preferredLang, setPreferredLang } = useLanguage();
  const ui = getUiStrings(preferredLang);
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const buttonRef = useRef(null);
  const itemRefs = useRef(new Map());

  const languages = getEnabledLanguages();
  const preferred = getLanguage(preferredLang);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (code) => {
    setPreferredLang(code);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onButtonKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        const first = itemRefs.current.get(preferredLang) || itemRefs.current.values().next().value;
        first?.focus();
      });
    }
  };

  const onItemKeyDown = (e, code) => {
    const codes = languages.map((l) => l.code);
    const idx = codes.indexOf(code);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      itemRefs.current.get(codes[(idx + 1) % codes.length])?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      itemRefs.current.get(codes[(idx - 1 + codes.length) % codes.length])?.focus();
    }
  };

  return (
    <div className="language-control" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="btn language-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onButtonKeyDown}
        data-testid="language-button"
      >
        {ui.language}
        <span className="language-chip">{preferred?.label || preferredLang}</span>
        {isFallback && effectiveLang && effectiveLang !== preferredLang && (
          <span
            className="language-fallback-badge"
            title={ui.fallbackTitle}
            data-testid="language-fallback-badge"
          >
            {ui.fallbackBadge}
          </span>
        )}
      </button>

      {open && (
        <div className="language-menu" role="menu" data-testid="language-menu">
          {languages.map((lang) => {
            const active = lang.code === preferredLang;
            return (
              <button
                key={lang.code}
                ref={(el) => {
                  if (el) itemRefs.current.set(lang.code, el);
                  else itemRefs.current.delete(lang.code);
                }}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`language-option${active ? " active" : ""}`}
                onClick={() => choose(lang.code)}
                onKeyDown={(e) => onItemKeyDown(e, lang.code)}
                data-testid={`language-option-${lang.code}`}
              >
                <span className="language-option-label">{lang.label}</span>
                <span className="language-option-native">{lang.nativeName}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}