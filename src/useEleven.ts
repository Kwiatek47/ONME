import { useEffect, useRef, useState } from "react";
import type { VoiceConversation } from "@elevenlabs/client";
import { api } from "./lib";
import { voiceActions, type Execute } from "./voiceActions";

type State = "off" | "connecting" | "listening" | "speaking";
type Settings = {
  enabled: boolean;
  sid: string;
  context: string;
  execute: Execute;
  message: (role: "user" | "assistant", text: string) => void;
  error: (text: string) => void;
  correct: (original: string, edited: string) => void;
};
const failed =
  "Nie udało się połączyć z Olą. Spróbuj ponownie lub wpisz pytanie.";
export function useEleven(settings: Settings) {
  const [state, setState] = useState<State>("off");
  const latest = useRef(settings);
  latest.current = settings;
  const session = useRef<VoiceConversation | null>(null);
  const pending = useRef<AbortController | null>(null);

  function stop() {
    pending.current?.abort();
    pending.current = null;
    const active = session.current;
    session.current = null;
    if (active) {
      active.setMicMuted(true);
      void active.endSession().catch(() => {});
    }
    setState("off");
  }
  useEffect(() => {
    if (!settings.enabled) stop();
    const hidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hidden);
      stop();
    };
  }, [settings.enabled, settings.sid]);
  function sync() {
    session.current?.sendContextualUpdate(latest.current.context);
  }
  useEffect(sync, [settings.context]);
  async function start() {
    if (!latest.current.enabled || pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    const live = () => !signal.aborted && latest.current.enabled;
    const fail = (msg: string) => {
      if (!live()) return;
      stop();
      latest.current.error(msg);
    };
    setState("connecting");
    const timeout = window.setTimeout(
      () => fail("Sprawdź połączenie i pozwól na dostęp do mikrofonu."),
      22000,
    );
    try {
      // Ask before creating a billable session. Never send this stream to our backend.
      if (!navigator.mediaDevices?.getUserMedia)
        return fail("Mikrofon wymaga HTTPS lub localhost.");
      const permission = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      permission.getTracks().forEach((t) => t.stop());
      if (!live()) return;
      const [{ Conversation }, { signedUrl }] = await Promise.all([
        import("@elevenlabs/client"),
        api<{ signedUrl: string }>(
          "eleven/session",
          { sid: settings.sid },
          signal,
        ).catch((err) => {
          fail(
            err instanceof Error && err.message.startsWith("Odczekaj")
              ? err.message
              : failed,
          );
          throw err;
        }),
      ]);
      if (!live()) return;
      const call = await Conversation.startSession({
        signedUrl,
        connectionType: "websocket",
        textOnly: false,
        useWakeLock: false,
        stripAudioTags: true,
        clientTools: Object.fromEntries(
          voiceActions.map((action) => [
            action,
            (params: unknown) =>
              live()
                ? latest.current.execute(action, params)
                : "Rozmowa zakończona.",
          ]),
        ),
        onModeChange: ({ mode }) => {
          if (live()) setState(mode);
        },
        onMessage: ({ role, message }) => {
          if (live() && message.trim())
            latest.current.message(
              role === "agent" ? "assistant" : "user",
              message,
            );
        },
        onAgentResponseCorrection: ({
          original_agent_response,
          corrected_agent_response,
        }) => {
          if (live())
            latest.current.correct(
              original_agent_response,
              corrected_agent_response,
            );
        },
        onDisconnect: ({ reason }) => {
          if (!live()) return;
          if (reason === "error") fail(failed);
          else stop();
        },
        onError: () => fail(failed),
      });
      if (!live()) {
        await call.endSession();
        return;
      }
      session.current = call;
      setState((s) => (s === "connecting" ? "listening" : s));
      sync();
    } catch (error) {
      fail(
        error instanceof DOMException &&
          ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(
            error.name,
          )
          ? "Sprawdź dostęp do mikrofonu. Możesz też wpisać pytanie."
          : failed,
      );
    } finally {
      window.clearTimeout(timeout);
    }
  }
  function send(text: string) {
    if (!session.current) return false;
    session.current.sendUserMessage(text);
    return true;
  }
  return {
    state,
    start,
    stop,
    send,
    connecting: state === "connecting",
    running: state !== "off",
  };
}
