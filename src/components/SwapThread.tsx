"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_CHAT_LEN, timeAgo, type PublicMessage } from "@/lib/swaps";

const POLL_MS = 8000;

export default function SwapThread({
  swapId,
  showToast,
}: {
  swapId: string;
  showToast: (msg: string) => void;
}) {
  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/swaps/${swapId}/messages`);
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages);
    } catch {
      // keep stale messages
    }
  }, [swapId]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  // autoscroll to newest on new messages
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/swaps/${swapId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error ?? "Couldn't send — try again");
        return;
      }
      setDraft("");
      load();
    } catch {
      showToast("Couldn't send — try again");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mt-3 border-t border-white/5 pt-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-white/40">Chat</p>
      <div
        ref={listRef}
        className="mt-2 max-h-44 space-y-2 overflow-y-auto pr-1"
      >
        {messages.length === 0 && (
          <p className="text-xs text-white/30">No messages yet — say hi.</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-2xl px-3 py-1.5 text-xs ${
                m.mine ? "bg-white/15 text-white" : "bg-white/5 text-white/80"
              }`}
            >
              {!m.mine && m.displayName && (
                <p className="mb-0.5 text-[10px] font-medium text-white/40">{m.displayName}</p>
              )}
              <p className="leading-snug">{m.body}</p>
              <p className={`mt-0.5 text-[9px] ${m.mine ? "text-white/40" : "text-white/30"}`}>
                {timeAgo(m.ageMin)}
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, MAX_CHAT_LEN))}
          onKeyDown={(e) => e.key === "Enter" && send()}
          placeholder="Message…"
          className="min-w-0 flex-1 rounded-full bg-white/5 px-3 py-2 text-xs outline-none placeholder:text-white/30 focus:bg-white/10"
        />
        <button
          onClick={send}
          disabled={!draft.trim() || sending}
          className="rounded-full bg-white px-3 py-2 text-xs font-semibold text-black transition hover:bg-white/90 disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </div>
  );
}
