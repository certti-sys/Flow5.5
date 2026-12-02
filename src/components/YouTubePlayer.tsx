// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Play, Pause, Volume2, VolumeX, Maximize, SkipBack, SkipForward, Settings } from "lucide-react";
import { Button } from "./ui/button";
import { Slider } from "./ui/slider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { formatVideoTime } from "@/lib/videoUtils";
import { useLessonProgress } from "@/hooks/useLessonProgress";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

interface YouTubePlayerProps {
  videoId: string;
  courseId: string;
  lessonId: string;
  onProgressUpdate?: (progress: number) => void;
}

/** Mesmo critério do iframe:iPhone/iPad/Android. */
const isMobile = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

export default function YouTubePlayer({
  videoId,
  courseId,
  lessonId,
  onProgressUpdate,
}: YouTubePlayerProps) {
  const { user } = useAuth();
  const { progress: savedProgress, completed, updateProgress, markCompleted } = useLessonProgress(
    user?.id || null,
    lessonId,
    courseId
  );

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeoutRef = useRef<NodeJS.Timeout>();
  const progressIntervalRef = useRef<NodeJS.Timeout>();
  const saveProgressIntervalRef = useRef<NodeJS.Timeout>();
  const iframeId = useRef<string>(`yt-${courseId}-${lessonId}-${Math.random().toString(36).slice(2)}`);
  // Restaura o ponto salvo uma única vez. Sem isso, cada `infoDelivery` (que
  // repete a duração a cada segundo) reenviava o seek e o vídeo voltava.
  const hasRestoredProgress = useRef(false);
  // Uma troca automática de domínio por aula (ver efeito de timeout).
  const autoRetried = useRef(false);
  // O aluno já pediu play e o vídeo ainda não chegou a tocar.
  const autoplayPendingRef = useRef(false);
  const retryPlayRef = useRef(false);
  const hasStartedRef = useRef(false);
  // Distingue o imersivo pedido pelo aluno do imersivo automático ao girar,
  // para voltar ao retrato não fechar o que ele abriu manualmente.
  const immersiveManualRef = useRef(false);
  const immersiveByRotationRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [played, setPlayed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [showPoster, setShowPoster] = useState(true);
  // Fallback de tela cheia onde `requestFullscreen` em <div> não existe (iOS).
  const [immersive, setImmersive] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [reloadCount, setReloadCount] = useState(0);
  const [loadTimedOut, setLoadTimedOut] = useState(false);
  // Alguns bloqueadores/redes barram um dos domínios do YouTube. Alternar no
  // "Tentar novamente" cobre esse caso sem depender de configuração do aluno.
  const [embedHost, setEmbedHost] = useState<"www.youtube.com" | "www.youtube-nocookie.com">(
    "www.youtube-nocookie.com",
  );
  const [iframeLoaded, setIframeLoaded] = useState(false);
  const [apiReady, setApiReady] = useState(false);
  const [apiErrorCode, setApiErrorCode] = useState<number | null>(null);
  // Piscada preta curta: o embed do YouTube desenha logo/título/menus durante
  // play, pause e seek mesmo com controls=0. Cobrir a transição esconde isso.
  const [maskVisible, setMaskVisible] = useState(false);
  const maskTimeoutRef = useRef<NodeJS.Timeout>();

  const flashMask = (ms: number) => {
    if (maskTimeoutRef.current) clearTimeout(maskTimeoutRef.current);
    setMaskVisible(true);
    maskTimeoutRef.current = setTimeout(() => setMaskVisible(false), ms);
  };

  useEffect(() => () => {
    if (maskTimeoutRef.current) clearTimeout(maskTimeoutRef.current);
  }, []);

  const thumbnailUrl = `https://img.youtube.com/vi/${videoId}/sddefault.jpg`;
  const thumbnailFallbackUrl = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const getIframeSrc = () => {
    const params = new URLSearchParams({
      autoplay: isMobile() ? "0" : "1",
      mute: "1",
      controls: "0",
      showinfo: "0",
      modestbranding: "1",
      rel: "0",
      iv_load_policy: "3",
      disablekb: "1",
      fs: "0",
      cc_load_policy: "0",
      playsinline: "1",
      enablejsapi: "1",
      origin: window.location.origin,
      widget_referrer: window.location.origin,
      autohide: "1",
      loop: "0",
      playlist: videoId,
    });
    
    return `https://${embedHost}/embed/${videoId}?${params}`;
  };

  // Trocar de aula (ou recarregar o iframe) recomeça a restauração de progresso.
  useEffect(() => {
    hasRestoredProgress.current = false;
    retryPlayRef.current = false;
    // Se o player está sendo recriado (troca de domínio/retry) e o aluno já
    // pediu play, o novo player também precisa receber o playVideo.
    autoplayPendingRef.current = hasStartedRef.current;
    setLoadTimedOut(false);
    setIframeLoaded(false);
    setApiReady(false);
  }, [videoId, reloadCount]);

  // Só uma troca de aula zera a tentativa automática de domínio; recarregar o
  // iframe (inclusive pela própria troca automática) não pode zerar.
  useEffect(() => {
    autoRetried.current = false;
  }, [videoId]);

  // Em redes/extensões que bloqueiam o iframe do YouTube o player fica preto
  // e sem duração. Antes de desistir, tenta uma vez o outro domínio do embed
  // automaticamente; se nem assim carregar, mostra o aviso com o link.
  useEffect(() => {
    if (!hasStarted || duration > 0) {
      setLoadTimedOut(false);
      return;
    }

    const timer = setTimeout(() => {
      if (!autoRetried.current) {
        autoRetried.current = true;
        setApiReady(false);
        setIframeLoaded(false);
        setPlayed(0);
        setDuration(0);
        setEmbedHost((host) =>
          host === "www.youtube.com" ? "www.youtube-nocookie.com" : "www.youtube.com",
        );
        setReloadCount((count) => count + 1);
        return;
      }
      setLoadTimedOut(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [hasStarted, duration, reloadCount]);

  const sendCommand = (command: string, args: any = []) => {
    if (!iframeRef.current) return;
    
    iframeRef.current.contentWindow?.postMessage(
      JSON.stringify({
        event: "command",
        func: command,
        args: args,
      }),
      "*"
    );
  };

  useEffect(() => {
    if (!hasStarted) return;

    const iframe = iframeRef.current;
    if (!iframe) return;

    const handleLoad = () => {
      setIsReady(true);
      setIframeLoaded(true);

      try {
        iframeRef.current?.contentWindow?.postMessage(
          // O canal padrão é o "widget"; sem ele o player não responde.
          JSON.stringify({ event: "listening", id: iframeId.current, channel: "widget" }),
          "*"
        );
        sendCommand("addEventListener", ["onStateChange", "onError"]);
      } catch {}
      
      setTimeout(() => {
        // O embed começa mudo para poder carregar. O YouTube só aceita
        // unMute depois de um gesto do usuário: no desktop o autoplay já é
        // gesto suficiente; no mobile o unMute acontece em handleFirstPlay
        // (o toque no poster). Não desmutar aqui no mobile evita que o
        // player seja bloqueado e o vídeo fique sem som para sempre.
        if (!isMobile()) {
          sendCommand("unMute");
          sendCommand("setVolume", volume);
          setIsMuted(false);
        }
        startProgressTracking();
      }, 500);
    };

    iframe.addEventListener("load", handleLoad);
    return () => {
      iframe.removeEventListener("load", handleLoad);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    };
  }, [hasStarted, reloadCount]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      
      try {
        const data = JSON.parse(event.data);
        
        if (data.event === "infoDelivery" && data.info?.duration) {
          const newDuration = data.info.duration;
          setDuration(newDuration);

          // Aula já concluída (ou quase no fim) recomeça do zero: buscar 100%
          // levava o vídeo direto para o final e a tela ficava preta.
          if (
            !hasRestoredProgress.current &&
            savedProgress > 0 &&
            savedProgress < 95 &&
            newDuration > 0
          ) {
            hasRestoredProgress.current = true;
            const seekTime = (savedProgress / 100) * newDuration;
            setTimeout(() => sendCommand("seekTo", [seekTime, true]), 500);
          }
        }
        
        if (data.event === "infoDelivery" && data.info?.currentTime !== undefined) {
          const progress = data.info.currentTime / duration;
          if (!isNaN(progress)) setPlayed(progress);
        }

        // O player avisa quando o próprio YouTube recusa a reprodução embutida.
        if (data.event === "onError") {
          setApiErrorCode(Number(data.info) || 0);
          setLoadTimedOut(true);
        }

        if (data.event === "onReady") {
          setApiReady(true);
          setIsReady(true);

          // Comandos enviados antes do player ficar pronto são descartados.
          // Era isso que deixava o vídeo em 0:00 em alguns navegadores.
          setTimeout(() => {
            sendCommand("getDuration");
            sendCommand("getCurrentTime");
            // No mobile o player começa mudo por política do YouTube. O
            // primeiro toque (handleFirstPlay) é o gesture que autoriza
            // áudio: desmuta aqui, quando o iframe já está pronto.
            if (isMobile() && hasStartedRef.current) {
              sendCommand("unMute");
              sendCommand("setVolume", volume);
              setIsMuted(false);
            }
            if (hasStartedRef.current && autoplayPendingRef.current) {
              sendCommand("playVideo");
            }
          }, 300);
        }
        
        if (data.event === "onStateChange" && data.info === 0) {
          setIsPlaying(false);
          // Fim do vídeo: volta o pôster para não exibir a grade de
          // recomendações do YouTube.
          setShowPoster(true);
          flashMask(700);
          if (!completed) {
            handleMarkCompleted();
          }
        }
        
        if (data.event === "onStateChange" && data.info === 1) {
          autoplayPendingRef.current = false;
          setIsPlaying(true);
          flashMask(450);
        }
        if (data.event === "onStateChange" && data.info === 2) {
          setIsPlaying(false);
          flashMask(700);
        }
        // -1 = não iniciado: o autoplay não pegou. Tenta tocar de novo, mas
        // só enquanto o aluno já pediu play e o vídeo ainda não começou.
        if (data.event === "onStateChange" && data.info === -1 && hasStartedRef.current) {
          if (!retryPlayRef.current) {
            retryPlayRef.current = true;
            setTimeout(() => sendCommand("playVideo"), 600);
          }
        }
      } catch {}
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [duration, savedProgress, completed]);

  const startProgressTracking = () => {
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    progressIntervalRef.current = setInterval(() => {
      sendCommand("getCurrentTime");
      sendCommand("getDuration");
    }, 1000);
  };

  useEffect(() => {
    if (!isPlaying || !user) return;

    if (saveProgressIntervalRef.current) clearInterval(saveProgressIntervalRef.current);

    saveProgressIntervalRef.current = setInterval(() => {
      if (duration > 0 && played > 0) {
        const progressPercent = played * 100;
        updateProgress(progressPercent);
        onProgressUpdate?.(progressPercent);
      }
    }, 10000);

    return () => {
      if (saveProgressIntervalRef.current) clearInterval(saveProgressIntervalRef.current);
    };
  }, [isPlaying, played, duration, user, updateProgress, onProgressUpdate]);

  useEffect(() => {
    if (showControls && isPlaying) {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
      controlsTimeoutRef.current = setTimeout(() => setShowControls(false), 3000);
    }
    return () => { if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current); };
  }, [showControls, isPlaying]);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);

    // Girar para paisagem entra em tela cheia SEM Fullscreen API: no Android
    // isso evita o toast "deslize para baixo..." e no iOS funciona onde
    // requestFullscreen em <div> é barrado. Usa dimensão da viewport (mais
    // confiável que screen.orientation em WebView), com limiar para não
    // confundir a barra de endereço encolhida com paisagem.
    const orientationHandler = () => {
      if (!isMobile() || !hasStartedRef.current) return;
      const landscape =
        window.matchMedia("(orientation: landscape)").matches &&
        window.innerWidth > window.innerHeight * 1.1;
      if (landscape && !immersiveManualRef.current) {
        immersiveByRotationRef.current = true;
        setImmersive(true);
      } else if (!landscape && immersiveByRotationRef.current) {
        immersiveByRotationRef.current = false;
        setImmersive(false);
      }
    };
    window.addEventListener("orientationchange", orientationHandler);
    window.addEventListener("resize", orientationHandler);
    // Voltar do Android / Escape no desktop saem do imersivo em vez de
    // sair da aula (não há fullscreen do sistema para o botão voltar fechar).
    const popHandler = () => setImmersive(false);
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setImmersive(false);
    };
    window.addEventListener("popstate", popHandler);
    window.addEventListener("keydown", keyHandler);
    orientationHandler();

    return () => {
      document.removeEventListener("fullscreenchange", handler);
      window.removeEventListener("orientationchange", orientationHandler);
      window.removeEventListener("resize", orientationHandler);
      window.removeEventListener("popstate", popHandler);
      window.removeEventListener("keydown", keyHandler);
    };
  }, []);

  const togglePlay = () => {
    if (isPlaying) {
      sendCommand("pauseVideo");
      setIsPlaying(false);
    } else {
      // Todo play do aluno é um gesture: garante áudio no mobile, onde o
      // embed começa mudo e o autoplay não pode desmutar sozinho.
      if (isMobile() && isMuted) {
        sendCommand("unMute");
        sendCommand("setVolume", volume);
        setIsMuted(false);
      }
      sendCommand("playVideo");
      setIsPlaying(true);
    }
    flashMask(450);
  };

  const handleSeek = (value: number[]) => {
    const newPlayed = value[0] / 100;
    const seekTime = newPlayed * duration;
    sendCommand("seekTo", [seekTime, true]);
    setPlayed(newPlayed);
    flashMask(450);
  };

  const handleVolumeChange = (value: number[]) => {
    const newVolume = value[0];
    setVolume(newVolume);
    sendCommand("setVolume", newVolume);
    setIsMuted(newVolume === 0);
  };

  const toggleMute = () => {
    if (isMuted) {
      sendCommand("unMute");
      sendCommand("setVolume", volume);
      setIsMuted(false);
    } else {
      sendCommand("mute");
      setIsMuted(true);
    }
  };

  const skip = (seconds: number) => {
    const currentTime = played * duration;
    const newTime = Math.max(0, Math.min(duration, currentTime + seconds));
    sendCommand("seekTo", [newTime, true]);
    flashMask(450);
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;

    // Mobile (Android e iOS): Fullscreen API no <div> dispara no Android o
    // toast "deslize de cima para baixo..." e é barrada no iOS. O imersivo
    // CSS cobre a viewport sem chamar a API — é o mesmo visual, sem o erro.
    if (isMobile()) {
      if (immersive || immersiveByRotationRef.current) {
        immersiveManualRef.current = false;
        immersiveByRotationRef.current = false;
        setImmersive(false);
      } else {
        immersiveManualRef.current = true;
        setImmersive(true);
      }
      return;
    }

    if (immersive) {
      immersiveManualRef.current = false;
      setImmersive(false);
      return;
    }
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
        return;
      }
      await document.exitFullscreen();
      return;
    } catch {
      immersiveManualRef.current = true;
      setImmersive(true);
    }
  };

  const handleMarkCompleted = async () => {
    if (!user) return;
    await markCompleted();
    toast.success('Parabéns! Aula concluída!');
  };

  const handlePlaybackRateChange = (rate: number) => {
    setPlaybackRate(rate);
    sendCommand("setPlaybackRate", [rate]);
  };

  const speedOptions = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const qualityOptions = ["Auto"];

  const handleFirstPlay = () => {
    setShowPoster(false);
    setHasStarted(true);
    hasStartedRef.current = true;
    autoplayPendingRef.current = true;
    retryPlayRef.current = false;
    if (!isMobile()) {
      setTimeout(() => sendCommand("playVideo"), 300);
    }
  };

  const retryLoad = () => {
    setLoadTimedOut(false);
    setApiErrorCode(null);
    setIsReady(false);
    setIframeLoaded(false);
    setApiReady(false);
    setPlayed(0);
    setDuration(0);
    // Alterna o domínio do embed: se um deles estiver bloqueado na rede, o
    // outro pode funcionar.
    setEmbedHost((host) =>
      host === "www.youtube.com" ? "www.youtube-nocookie.com" : "www.youtube.com",
    );
    setReloadCount((count) => count + 1);
  };

  const failureMessage = (() => {
    if (apiErrorCode === 101 || apiErrorCode === 150) {
      return "O dono deste vídeo não permite reprodução fora do YouTube. Assista pelo link abaixo.";
    }
    if (apiErrorCode === 100) {
      return "Este vídeo não está mais disponível no YouTube (removido ou privado).";
    }
    if (apiErrorCode === 153) {
      return "O YouTube recusou a reprodução embutida neste navegador (código 153). Abra pelo link abaixo.";
    }
    if (apiErrorCode) {
      return `O YouTube recusou a reprodução embutida (código ${apiErrorCode}).`;
    }
    if (!iframeLoaded) {
      return "O player do YouTube não abriu aqui — normalmente bloqueio de rede, DNS ou extensão do navegador.";
    }
    if (!apiReady) {
      return "O player do YouTube não conseguiu iniciar — normalmente bloqueio de rede, DNS, extensão ou política do navegador.";
    }
    return "O player abriu, mas o vídeo não começou. Pode ser bloqueio de cookies de terceiros ou de reprodução automática.";
  })();

  return (
    <div
      ref={containerRef}
      className={`w-full bg-black overflow-hidden group ${
        immersive ? "z-[9999] rounded-none" : "relative rounded-lg"
      }`}
      // Inline style vence as classes do Tailwind: `relative` e `fixed` são
      // utilitários de `position` e a ordem da folha não é garantida. Sem
      // `position: fixed` + altura explícita, o container colapsa (filhos são
      // absolute) e o `overflow-hidden` corta o vídeo — sobra só o áudio.
      style={immersive
        ? { position: "fixed", inset: 0, width: "100vw", height: "100dvh", userSelect: "none" }
        : { aspectRatio: "16/9", userSelect: "none" }}
      onMouseMove={() => setShowControls(true)}
      onMouseLeave={() => isPlaying && setShowControls(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {showPoster && (
        <div
          // Antes do play fica acima de tudo; no fim do vídeo desce para
          // baixo dos controles, senão a barra deixa de responder.
          className={`absolute inset-0 cursor-pointer ${hasStarted ? "z-20" : "z-40"}`}
          onClick={handleFirstPlay}
        >
          <img
            src={thumbnailUrl}
            alt="Video thumbnail"
            className="w-full h-full object-cover"
            onError={(e) => {
              const img = e.currentTarget;
              if (!img.src.endsWith("hqdefault.jpg")) img.src = thumbnailFallbackUrl;
            }}
          />
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center hover:bg-black/40 transition-colors">
            <div className="w-20 h-20 bg-primary rounded-full flex items-center justify-center hover:scale-110 transition-transform shadow-2xl">
              <Play className="h-10 w-10 text-primary-foreground ml-1" fill="currentColor" />
            </div>
          </div>
        </div>
      )}

      {hasStarted && (
        <div className="absolute inset-0 overflow-hidden">
          <iframe
            ref={iframeRef}
            key={reloadCount}
            id={iframeId.current}
            src={getIframeSrc()}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            // O YouTube exige um referrer válido no embed; sem isso o player
            // retorna o erro 153 (tela preta). A política abaixo garante o
            // envio da origem mesmo que a página use uma política restritiva.
            referrerPolicy="strict-origin-when-cross-origin"
            title="YouTube video player"
            // Overscan proposital: o embed desenha logo no canto, título no
            // hover e a grade final. Ampliar e cortar tira essas bordas de
            // vista. pointer-events:none impediria o hover de reativar o
            // chrome do YouTube — quem captura o clique é o véu abaixo.
            style={{
              position: "absolute",
              top: "-10%",
              left: "-4%",
              width: "108%",
              height: "124%",
              maxWidth: "none",
              border: 0,
              pointerEvents: "none",
            }}
          />
          <div
            className="absolute inset-0 z-10"
            style={{ pointerEvents: "auto", background: "transparent" }}
            onClick={() => {
              // No mobile o embed inicia mudo. O primeiro toque no vídeo é
              // um gesture válido do usuário: liga o som sem pausar. Os
              // próximos toques alternam play/pause normalmente.
              if (isMobile() && isMuted) {
                sendCommand("unMute");
                sendCommand("setVolume", volume);
                setIsMuted(false);
                return;
              }
              togglePlay();
            }}
            onDoubleClick={toggleFullscreen}
          />
          {maskVisible && (
            <div className="absolute inset-0 z-20 bg-black pointer-events-none" aria-hidden="true" />
          )}
        </div>
      )}

      {!isReady && hasStarted && !loadTimedOut && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50 z-20">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      )}

      {loadTimedOut && hasStarted && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center">
          <p className="text-white text-sm font-semibold">O vídeo não carregou aqui</p>
          <p className="text-white/60 text-xs max-w-sm leading-relaxed">{failureMessage}</p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <a
              href={watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center h-9 px-4 rounded-lg bg-primary text-primary-foreground text-[13px] font-bold hover:bg-primary/90 transition-colors"
            >
              Abrir no YouTube
            </a>
            <Button
              variant="outline"
              onClick={retryLoad}
              className="h-9 px-4 rounded-lg border-white/15 bg-white/5 text-white hover:bg-white/10 text-[13px] font-bold"
            >
              Tentar novamente
            </Button>
          </div>
        </div>
      )}

      <div
        className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-4 transition-opacity duration-300 z-30 ${
          showControls || !isPlaying ? "opacity-100" : "opacity-0"
        }`}
        style={{ pointerEvents: showControls || !isPlaying ? "auto" : "none" }}
      >
        <div className="mb-3">
          <Slider value={[played * 100]} max={100} step={0.1} onValueChange={handleSeek} className="cursor-pointer" />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="icon" onClick={togglePlay} className="h-9 w-9 text-white hover:bg-primary/20">
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </Button>
            <Button variant="ghost" size="icon" onClick={() => skip(-10)} className="h-8 w-8 text-white hover:bg-primary/20">
              <SkipBack className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => skip(10)} className="h-8 w-8 text-white hover:bg-primary/20">
              <SkipForward className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={toggleMute} className="h-8 w-8 text-white hover:bg-primary/20">
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </Button>
              <Slider value={[isMuted ? 0 : volume]} max={100} step={1} onValueChange={handleVolumeChange} className="w-20 cursor-pointer" />
            </div>
            <span className="text-white text-sm font-medium">
              {formatVideoTime(played * duration)} / {formatVideoTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-white hover:bg-primary/20">
                  <Settings className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-background/95 backdrop-blur">
                <DropdownMenuLabel>Velocidade</DropdownMenuLabel>
                {speedOptions.map((speed) => (
                  <DropdownMenuItem
                    key={speed}
                    onClick={() => handlePlaybackRateChange(speed)}
                    className={playbackRate === speed ? "bg-primary/20" : ""}
                  >
                    {speed}x {playbackRate === speed && "✓"}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Qualidade</DropdownMenuLabel>
                {qualityOptions.map((quality) => (
                  <DropdownMenuItem key={quality} className="bg-primary/20">
                    {quality} ✓
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="ghost" size="icon" onClick={toggleFullscreen} className="h-8 w-8 text-white hover:bg-primary/20">
              <Maximize className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}