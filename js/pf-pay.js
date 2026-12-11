/* global BigInt */
// pf-pay.js — Project Freedom stakes and payouts for the games (browser, no build step needed).
// Source of truth: freedom-payouts/public/pf-pay.js. A copy lives in every game, so no game loads payment code from another site.
//
//   const st = await pfStatus();                                   // escrow address, limits, on/off
//   const { signature } = await pfDeposit({ game, room, amount, rpc, onStatus });   // player stakes
//   const sig = await pfSign({ game, room, result, deposits });    // player (or owner) signs the result
//   const r = await pfSettle({ game, room, result, deposits, signatures });          // server pays
//
// result is the winner's wallet address, "draw" (everyone gets their stake back) or "refund"
// (one unmatched stake back, 30 min after the deposit).
export const PF_API = "https://freedom-payouts.vercel.app";
const WEB3 = "https://esm.sh/@solana/web3.js@1.98.0";
// Pinned: stakes only ever go to this escrow and only in this token, whatever any server answers.
export const PF_ESCROW = "DH7dt4GiS6sECbrK7uxjoRTLkBvyVDevWamm6hR6p69K", PF_MINT = "DGNPSiTrX5xnKcpVKBaXUsWBZbFuA2cJcb7fUJmoAJrd";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

let statusCache = null, statusAt = 0;
export async function pfStatus(force = false) {
  if (!force && statusCache && Date.now() - statusAt < 60_000) return statusCache;
  const r = await fetch(PF_API + "/api/status", { cache: "no-store" });
  statusCache = await r.json(); statusAt = Date.now();
  return statusCache;
}

/** Exactly the text the server checks. Keep in sync with freedom-payouts/lib/core.js. */
export function pfMessage({ game, room, result, deposits }) {
  return ["Project Freedom payout v1", `game: ${game}`, `room: ${room}`, `result: ${result}`, `deposits: ${[...deposits].sort().join(",")}`].join("\n");
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b) break; s = "1" + s; }
  return s;
}

// any Solana wallet through the shared Project Freedom connector (pf-wallet.js); old Phantom-only path as fallback
const phantom = () => window.PFWallet?.provider || (window.phantom?.solana?.isPhantom ? window.phantom.solana : window.solana?.isPhantom ? window.solana : null);

/** Player sends the stake to the escrow, with the memo pf:<game>:<room> in the same transaction. */
// Blockhash and confirmation come from the payout server (/api/chain): public Solana RPC endpoints refuse browser
// requests from our sites, and an RPC key must never be in game code. The wallet itself sends the transaction.
async function chain(q) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(PF_API + "/api/chain?" + q, { cache: "no-store" }); const j = await r.json(); if (r.ok) return j; if (r.status < 500) throw new Error(j.error || "Bad request."); }
    catch (e) { if (i === 2) throw e; }
    await new Promise(res => setTimeout(res, 1200));
  }
  throw new Error("Blockchain is not reachable right now. Try again in a moment.");
}

/** Player sends the stake to the escrow, with the memo pf:<game>:<room> in the same transaction.
 *  `rpc` is accepted for older game code but no longer used. */
export async function pfDeposit({ game, room, amount, rpc, onStatus = () => {} }) {
  const p = phantom(); if (!p) throw new Error("No Solana wallet found.");
  if (!p.publicKey) await p.connect();
  onStatus("Checking the payout server…");
  const st = await pfStatus(true);
  if (!st.enabled || !st.escrow) throw new Error("Token games are paused right now. No tokens were sent.");
  if (st.escrow !== PF_ESCROW || st.mint !== PF_MINT) throw new Error("Payout server answered with an unknown escrow. No tokens were sent.");
  const min = st.minStake || 1;
  if (!(amount >= min) || amount > st.maxStake) throw new Error(`Stake must be between ${min.toLocaleString()} and ${st.maxStake.toLocaleString()} FREEDOM.`);
  const { PublicKey, Transaction, TransactionInstruction, ComputeBudgetProgram, SystemProgram } = await import(/* webpackIgnore: true */ /* @vite-ignore */ WEB3);
  const me = new PublicKey(p.publicKey.toString()), mint = new PublicKey(st.mint), escrow = new PublicKey(st.escrow);
  const tokenP = new PublicKey(TOKEN), ataP = new PublicKey(ATA);
  const ata = o => PublicKey.findProgramAddressSync([o.toBuffer(), tokenP.toBuffer(), mint.toBuffer()], ataP)[0];
  const from = ata(me), to = ata(escrow);
  const raw = BigInt(Math.round(amount * 10 ** st.decimals));
  const data = new Uint8Array(10); data[0] = 12; new DataView(data.buffer).setBigUint64(1, raw, true); data[9] = st.decimals;
  const tx = new Transaction()
    .add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 200_000 }))
    .add(new TransactionInstruction({ programId: ataP, data: new Uint8Array([1]), keys: [   // escrow token account, if missing
      { pubkey: me, isSigner: true, isWritable: true }, { pubkey: to, isSigner: false, isWritable: true }, { pubkey: escrow, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false }, { pubkey: SystemProgram.programId, isSigner: false, isWritable: false }, { pubkey: tokenP, isSigner: false, isWritable: false }] }))
    .add(new TransactionInstruction({ programId: tokenP, data, keys: [
      { pubkey: from, isSigner: false, isWritable: true }, { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: to, isSigner: false, isWritable: true }, { pubkey: me, isSigner: true, isWritable: false }] }))
    .add(new TransactionInstruction({ programId: new PublicKey(MEMO), keys: [{ pubkey: me, isSigner: true, isWritable: false }], data: new TextEncoder().encode(`pf:${game}:${room}`) }));
  // small SOL fee that pays this stake's payout on the blockchain (about 0.001 SOL); without it the server refuses the stake
  const fee = Math.min(Number(st.lockFeeLamports) || 0, 5_000_000);
  if (fee > 0) tx.add(SystemProgram.transfer({ fromPubkey: me, toPubkey: escrow, lamports: fee }));
  const { blockhash } = await chain("op=blockhash");
  tx.recentBlockhash = blockhash; tx.feePayer = me;
  onStatus("Approve the stake in your wallet…");
  const { signature } = await p.signAndSendTransaction(tx);
  onStatus("Confirming on the blockchain…");
  // a blockhash is valid for about 60-90 s: wait up to 2 minutes for the stake to be confirmed
  for (let t = Date.now(); ; ) {
    const st2 = await chain("op=status&sig=" + encodeURIComponent(signature)).catch(() => ({}));
    if (st2.err) throw new Error("The stake transaction failed. No tokens were taken.");
    if (st2.status === "confirmed" || st2.status === "finalized") break;
    if (Date.now() - t > 120000) throw new Error("The stake was sent but not confirmed yet. Check your wallet before trying again: TX " + signature);
    await new Promise(res => setTimeout(res, 2000));
  }
  onStatus("Stake confirmed ✅");
  return { signature, wallet: me.toBase58() };
}

/** The connected wallet signs the result. No transaction, no fee: just a signature. */
export async function pfSign({ game, room, result, deposits }) {
  const p = phantom(); if (!p) throw new Error("No Solana wallet found.");
  if (!p.publicKey) await p.connect();
  const { signature } = await p.signMessage(new TextEncoder().encode(pfMessage({ game, room, result, deposits })), "utf8");
  return { wallet: p.publicKey.toString(), signature: b58(signature) };
}

/** Ask the server to pay. Waits for deposits that are not final yet (about 15 seconds after staking). */
export async function pfSettle(body, onStatus = () => {}) {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(PF_API + "/api/settle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ error: "Payout server did not answer." }));
    if (r.ok) return j;
    if (r.status === 409 && /not final/i.test(j.error || "")) { onStatus("Waiting for the blockchain to finalise the stakes…"); await new Promise(res => setTimeout(res, 8000)); continue; }
    throw new Error(j.error || "Payout failed.");
  }
  throw new Error("Stakes are not final yet. Try again in a minute.");
}

/**
 * End of a staked game: every player signs the same result, the signatures travel through the game's own
 * database (store.put / store.watch), and as soon as all are there any client asks the server to pay.
 *   deposits: every stake transaction of the room
 *   seats:    the wallet of every seat, as the database rules bind it (p1Wallet, p1/wallet, players key),
 *             never taken from a deposit reference (anyone in the room could swap those)
 *   result:   the winner's SEAT wallet, "draw" or "cancel"-style "draw"
 *   store:    { put(wallet, signature), watch(cb(allSigs)) -> unsubscribe }
 * Before anything is signed it checks on the blockchain that exactly these seats staked, once each, the same
 * amount, and that the winner is one of them. Returns { result, players, pays(wallet), sign(), ask() }.
 */
export async function pfRoundUp({ game, room, deposits, seats, result, store, onStatus = () => {}, onPaid = () => {} }) {
  const bad = m => new Error(m + " Don't confirm anything: ask the owner.");
  if (!Array.isArray(seats) || seats.length !== deposits.length || seats.some(w => typeof w !== "string" || !w)) throw bad("The players of this room are not clear.");
  const chk = await pfInspect({ game, room, deposits });
  if (chk.some(x => x.paid)) { onPaid(null); throw new Error("This game has already been paid out."); }
  if (chk.length !== deposits.length || chk.some(x => !x.ok)) throw new Error("Stake problem: " + (chk.find(x => !x.ok)?.error || "not found"));
  if (chk.some(x => x.noFee)) throw bad("A stake was sent by an old version of the game without the SOL payout fee.");
  const players = chk.map(x => x.player);
  if (new Set(players).size !== players.length || [...seats].sort().join() !== [...players].sort().join()) throw bad("The stakes on the blockchain don't match the players of this room.");
  if (result !== "draw") {
    if (!seats.includes(result)) throw bad("The winner is not one of the players.");
    if (chk.some(x => x.amount !== chk[0].amount)) throw bad("The stakes are not equal.");
  }
  const body = { game, room, result, deposits };
  let paying = false, mySig = null;
  const stop = store.watch(async (sigs = {}) => {
    const have = players.filter(w => sigs[w]);
    onStatus(`${have.length}/${players.length} players confirmed`);
    if (have.length < players.length || paying) return;
    paying = true;
    try {
      const r = await pfSettle({ ...body, signatures: Object.fromEntries(players.map(w => [w, sigs[w]])) }, onStatus);
      stop && stop(); onPaid(r);
    } catch (e) {
      if (/already been paid/i.test(e.message)) { stop && stop(); onPaid(null); } else { paying = false; onStatus("Payout: " + e.message); }
    }
  });
  return {
    result, players,
    /** what this result means for `wallet`, in words the player sees before signing */
    pays: wallet => result === "draw" ? "Everyone gets their own stake back." : result === wallet ? "This result pays YOU." : "This result pays your opponent " + result.slice(0, 4) + "…" + result.slice(-4) + ".",
    sign: async () => { const s = await pfSign(body); mySig = s; await store.put(s.wallet, s.signature); return s; },
    ask: async () => {
      if (!mySig) mySig = await pfSign(body);
      const r = await fetch(PF_API + "/api/dispute", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, wallet: mySig.wallet, signature: mySig.signature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Could not reach the owner.");
    },
  };
}

/** Before joining a staked room: the creator's stake must really be on the blockchain, from the creator's seat
 *  wallet, for exactly the advertised amount, and not paid out yet. Throws with a plain reason otherwise. */
export async function pfCheckStake({ game, room, deposit, wallet, amount }) {
  if (!deposit || !wallet) throw new Error("The room creator has not staked yet.");
  const [x] = await pfInspect({ game, room, deposits: [deposit] });
  if (!x || !x.ok) throw new Error("The room creator's stake could not be verified: " + (x?.error || "not found") + " Don't stake in this room.");
  if (x.paid) throw new Error("The room creator's stake was already paid out. Don't stake in this room.");
  if (x.noFee) throw new Error("The room creator staked with an old version of the game. Don't stake in this room; the creator can get the stake back from the owner.");
  if (x.player !== wallet) throw new Error("The room creator's stake came from another wallet. Don't stake in this room.");
  if (x.amount !== Number(amount)) throw new Error(`The room says ${amount} FREEDOM but the creator staked ${x.amount}. Don't stake in this room.`);
  return x;
}

/** Who really deposited, read from the blockchain (not from the game database). */
export async function pfInspect({ game, room, deposits }) {
  const r = await fetch(PF_API + "/api/inspect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ game, room, deposits }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Payout server did not answer.");
  return j.deposits || [];
}
