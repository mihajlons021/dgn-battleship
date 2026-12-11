/* global BigInt */
// Project Freedom game login (same file in every game).
// Guests get an anonymous Firebase sign-in; wallet players get a sign-in whose user ID is their wallet
// address, after a free signature that the Project Freedom login server checks. The database rules then
// tie every seat, signature and leaderboard row to that user ID, so nobody can act for somebody else.
// The caller passes its own Firebase Auth functions, so this works with the modular and the compat SDK.
const AUTH_URL = "https://freedom-auth.vercel.app";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function b58(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = "1" + s; }
  return s;
}
function nonce() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return [...a].map(x => x.toString(16).padStart(2, "0")).join("");
}
const provider = () => window.PFWallet?.provider || (window.solana?.isPhantom ? window.solana : null);

export function makeLogin({ auth, signInAnonymously, signInWithCustomToken, onAuthStateChanged }) {
  const ready = new Promise(res => { const off = onAuthStateChanged(auth, () => { try { off(); } catch {} res(); }); });
  const single = fn => { let p = null; return () => p || (p = fn().finally(() => { p = null; })); };
  const isWallet = () => !!auth.currentUser && !auth.currentUser.isAnonymous;

  /** Any sign-in (keeps a wallet sign-in if there is one); returns the user ID. */
  const guest = single(async () => {
    await ready;
    if (!auth.currentUser) await signInAnonymously(auth);
    return auth.currentUser.uid;
  });

  /** Sign-in as the connected wallet (asks for one free signature when needed); returns the wallet address. */
  const wallet = single(async () => {
    await ready;
    const w = provider();
    if (!w) throw new Error("No Solana wallet found. Install Phantom or another Solana wallet.");
    if (!w.publicKey) await w.connect();
    const addr = w.publicKey.toString();
    if (auth.currentUser?.uid === addr) return addr;
    const now = Date.now();
    const message = ["Project Freedom login v1", `domain: ${window.location.host}`, `wallet: ${addr}`, `nonce: ${nonce()}`,
      `issued: ${new Date(now).toISOString()}`, `expires: ${new Date(now + 5 * 60_000).toISOString()}`].join("\n");
    let signed;
    try { signed = await w.signMessage(new TextEncoder().encode(message), "utf8"); }
    catch { throw new Error("Please approve the login signature in your wallet. It is free and moves no tokens."); }
    const r = await fetch(AUTH_URL + "/api/login", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: addr, message, signature: b58(signed.signature || signed) }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok || !j.token) throw new Error("Login failed: " + (j.error || "the login server did not answer. Try again."));
    await signInWithCustomToken(auth, j.token);
    return addr;
  });

  return { guest, wallet, isWallet, uid: () => auth.currentUser?.uid || null, ready };
}
