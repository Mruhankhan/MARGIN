/** Applies the saved theme before first paint to avoid a flash. Its hash is allowed by the CSP. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("margin-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t;}catch(e){}`;
/** sha256 of THEME_SCRIPT; tests/security.test.ts checks it stays in sync. */
export const THEME_SCRIPT_HASH = "sha256-kp+ubcOsdCeux3XaNfVZ5HoqBrsei5/19F/CRZbJs28=";
