// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import ReactPlayer from "react-player";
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
import { extractVideoUrl, getVideoConfig, formatVideoTime, detectPlatform, extractYouTubeVideoId, extractGoogleDriveId, extractBunnyVideoId, isAllowedDirectVideoUrl } from "@/lib/videoUtils";
import YouTubePlayer from "./YouTubePlayer";
import { useLessonProgress } from "@/hooks/useLessonProgress";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

interface UniversalVideoPlayerProps {
  videoUrl: string;
  courseId: string;
  lessonId: string;
  onProgressUpdate?: (progress: number) => void;
}

export default function UniversalVideoPlayer({
  videoUrl,
  courseId,
  lessonId,
  onProgressUpdate,
}: UniversalVideoPlayerProps) {
  const { user } = useAuth();
  const { progress: savedProgress, completed, updateProgress, markCompleted } = useLessonProgress(
    user?.id || null,
    lessonId,
    courseId
  );

  const playerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsTimeoutRef = useRef<NodeJS.Timeout>();

  const [isPlaying, setIsPlaying] = useState(false);
  const [played, setPlayed] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [processedUrl, setProcessedUrl] = useState("");
  const [platform, setPlatform] = useState("");
  const [videoConfig, setVideoConfig] = useState<any>({});
  const [youtubeVideoId, setYoutubeVideoId] = useState<string | null>(null);
  const [bunnyLoading, setBunnyLoading] = useState(false);

  useEffect(() => {
    if (!videoUrl) return;

    const cleanUrl = extractVideoUrl(videoUrl);
    const detectedPlatform = detectPlatform(cleanUrl);
    const config = getVideoConfig(cleanUrl);
    
    setPlatform(detectedPlatform);
    setVideoConfig(config);
    
    if (detectedPlatform === 'youtube') {
      const videoId = extractYouTubeVideoId(cleanUrl);
      setYoutubeVideoId(videoId);
      setProcessedUrl("");
    } else if (detectedPlatform === 'bunny') {
      // For Bunny.net videos
      setYoutubeVideoId(null);
      const isDirectFile = isAllowedDirectVideoUrl(cleanUrl);
      
      if (isDirectFile) {
        setProcessedUrl(cleanUrl);
      } else {
        // Use the embed URL directly with Bunny's recommended parameters
        // NOTE: Do NOT set referrerPolicy="no-referrer" on the iframe because
        // Bunny's "Block direct url file access" setting blocks requests without a Referer header.
        let embedUrl = cleanUrl;
        if (!embedUrl.includes('?')) {
          embedUrl += '?autoplay=false&loop=false&muted=false&preload=true&responsive=true';
        }
        setProcessedUrl(embedUrl);
      }
    } else if (detectedPlatform === 'panda-video' || detectedPlatform === 'vturb') {
      // For Panda Video and VTurb, use the clean URL directly for iframe
      setYoutubeVideoId(null);
      setProcessedUrl(cleanUrl);
    } else {
      setYoutubeVideoId(null);
      setProcessedUrl(cleanUrl);
    }

    setIsReady(false);
    setIsPlaying(false);
    setError(null);
  }, [videoUrl, user]);

  useEffect(() => {
    // Aula concluída (ou perto do fim) começa do zero: buscar 100% levava
    // direto ao final e a tela ficava preta.
    if (!isReady || !playerRef.current || savedProgress <= 0 || savedProgress >= 95) return;
    
    const progressFraction = savedProgress / 100;
    setPlayed(progressFraction);
    playerRef.current.seekTo(progressFraction);
  }, [isReady, savedProgress]);

  useEffect(() => {
    if (!isPlaying || !user) return;

    const interval = setInterval(() => {
      if (playerRef.current && duration > 0) {
        const currentTime = playerRef.current.getCurrentTime();
        const progressPercent = (currentTime / duration) * 100;
        updateProgress(progressPercent);
        onProgressUpdate?.(progressPercent);
      }
    }, 10000);

    return () => clearInterval(interval);
  }, [isPlaying, user, duration, updateProgress, onProgressUpdate]);

  useEffect(() => {
    if (showControls && isPlaying) {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, 3000);
    }

    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, [showControls, isPlaying]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);

    // Mesmo comportamento do YouTubePlayer: girar para paisagem no mobile
    // entra em imersivo CSS, sem Fullscreen API (evita o toast do Android).
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    const orientationHandler = () => {
      if (!isMobile || !isReady) return;
      const landscape =
        window.matchMedia("(orientation: landscape)").matches &&
        window.innerWidth > window.innerHeight * 1.1;
      setIsFullscreen(landscape);
    };
    window.addEventListener("orientationchange", orientationHandler);
    window.addEventListener("resize", orientationHandler);
    const keyHandler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsFullscreen(false);
    };
    window.addEventListener("keydown", keyHandler);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("orientationchange", orientationHandler);
      window.removeEventListener("resize", orientationHandler);
      window.removeEventListener("keydown", keyHandler);
    };
  }, [isReady]);

  // Define handleMouseMove before early returns that use it
  const handleMouseMove = () => setShowControls(true);

  // Render YouTube player separately
  if (youtubeVideoId) {
    return (
      <YouTubePlayer
        videoId={youtubeVideoId}
        courseId={courseId}
        lessonId={lessonId}
        onProgressUpdate={onProgressUpdate}
      />
    );
  }

  // Render Panda Video with iframe
  if (platform === 'panda-video' && processedUrl) {
    return (
      <div 
        ref={containerRef}
        className="relative w-full aspect-video bg-black rounded-lg overflow-hidden group"
        onMouseMove={handleMouseMove}
        onContextMenu={(e) => e.preventDefault()}
      >
        <iframe
          src={processedUrl}
          className="absolute inset-0 w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer"
          onLoad={() => setIsReady(true)}
        />
        {!isReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-black">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
          </div>
        )}
      </div>
    );
  }

  // Render VTurb with iframe
  if (platform === 'vturb' && processedUrl) {
    return (
      <div 
        ref={containerRef}
        className="relative w-full aspect-video bg-black rounded-lg overflow-hidden group"
        onMouseMove={handleMouseMove}
        onContextMenu={(e) => e.preventDefault()}
      >
        <iframe
          src={processedUrl}
          className="absolute inset-0 w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer"
          onLoad={() => setIsReady(true)}
        />
        {!isReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-black">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
          </div>
        )}
      </div>
    );
  }

  // Render Bunny.net with iframe (using /play/ URL to bypass domain restrictions)
  if (platform === 'bunny' && processedUrl) {
    // Check if it's a direct CDN file (mp4/m3u8) - fall through to ReactPlayer
    const isDirectFile = isAllowedDirectVideoUrl(processedUrl);
    
    if (!isDirectFile) {
      return (
        <div 
          ref={containerRef}
          className="relative w-full aspect-video bg-black rounded-lg overflow-hidden group"
          onMouseMove={handleMouseMove}
          onContextMenu={(e) => e.preventDefault()}
        >
          <iframe
            src={processedUrl}
            className="absolute inset-0 w-full h-full"
            loading="lazy"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="unsafe-url"
            onLoad={() => setIsReady(true)}
          />
          {!isReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-black">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
            </div>
          )}
        </div>
      );
    }
    // Direct CDN files fall through to ReactPlayer below
  }

  // Render Google Drive with iframe
  if (platform === 'google-drive' && processedUrl) {
    const driveId = extractGoogleDriveId(processedUrl);
    if (driveId) {
      const embedUrl = `https://drive.google.com/file/d/${driveId}/preview`;
      return (
        <div 
          ref={containerRef}
          className="relative w-full aspect-video bg-black rounded-lg overflow-hidden group"
          onMouseMove={handleMouseMove}
          onContextMenu={(e) => e.preventDefault()}
        >
          <iframe
            src={embedUrl}
            className="absolute inset-0 w-full h-full"
            allow="autoplay; fullscreen"
            allowFullScreen
            onLoad={() => setIsReady(true)}
          />
          {!isReady && (
            <div className="absolute inset-0 flex items-center justify-center bg-black">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
            </div>
          )}
        </div>
      );
    }
  }

  if (!processedUrl) {
    return (
      <div className="relative w-full bg-black rounded-lg overflow-hidden" style={{ aspectRatio: "16/9" }}>
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      </div>
    );
  }

  const togglePlay = () => setIsPlaying(!isPlaying);

  const handleProgress = (state: any) => setPlayed(state.played);

  const handleSeek = (value: number[]) => {
    const newPlayed = value[0] / 100;
    setPlayed(newPlayed);
    playerRef.current?.seekTo(newPlayed);
  };

  const handleVolumeChange = (value: number[]) => {
    const newVolume = value[0] / 100;
    setVolume(newVolume);
    setIsMuted(newVolume === 0);
  };

  const toggleMute = () => setIsMuted(!isMuted);

  const skip = (seconds: number) => {
    const currentTime = played * duration;
    const newTime = Math.max(0, Math.min(duration, currentTime + seconds));
    const newPlayed = newTime / duration;
    setPlayed(newPlayed);
    playerRef.current?.seekTo(newPlayed);
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;

    // Mobile: usa o mesmo imersivo do YouTubePlayer (sem Fullscreen API).
    if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
      setIsFullscreen(!isFullscreen);
      return;
    }

    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  };


  const handleMarkCompleted = async () => {
    if (!user) return;
    await markCompleted();
    toast.success('Parabéns! Aula concluída!');
  };

  const speedOptions = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const qualityOptions = ["Auto"];

  return (
    <div
      ref={containerRef}
      className={`w-full bg-black overflow-hidden group ${
        isFullscreen ? "z-[9999] rounded-none" : "relative rounded-lg"
      }`}
      // Inline style vence as classes: sem position:fixed + altura explícita,
      // o container colapsa (filhos absolute) e o vídeo desaparece no imersivo.
      style={isFullscreen
        ? { position: "fixed", inset: 0, width: "100vw", height: "100dvh", userSelect: "none" }
        : { aspectRatio: "16/9", userSelect: "none" }}
      onMouseMove={handleMouseMove}
      onMouseLeave={() => isPlaying && setShowControls(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="absolute inset-0 overflow-hidden">
        <ReactPlayer
          ref={playerRef}
          url={processedUrl}
          playing={isPlaying}
          volume={isMuted ? 0 : volume}
          playbackRate={playbackRate}
          width="100%"
          height="100%"
          style={{ position: 'absolute', top: 0, left: 0 }}
          onReady={() => {
            setIsReady(true);
            setError(null);
          }}
          onError={(error) => {
            console.error("Player error:", error);
            setError("Falha ao carregar o vídeo.");
          }}
          onDuration={(d) => setDuration(d)}
          onProgress={handleProgress}
          onEnded={() => {
            if (!completed) {
              setIsPlaying(false);
              handleMarkCompleted();
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          config={videoConfig}
          playsinline
          controls={false}
        />
      </div>

      <div
        className="absolute inset-0 cursor-pointer hidden md:block"
        onClick={togglePlay}
        style={{ pointerEvents: showControls || !isPlaying ? "auto" : "none" }}
      />

      {!isReady && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      )}

      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/70 p-6 text-center">
          <p className="text-white text-sm">{error}</p>
        </div>
      )}

      <div
        className={`absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-4 transition-opacity duration-300 ${
          showControls || !isPlaying ? "opacity-100" : "opacity-0"
        }`}
        style={{ pointerEvents: showControls || !isPlaying ? "auto" : "none" }}
      >
        <div className="mb-3">
          <Slider
            value={[played * 100]}
            max={100}
            step={0.1}
            onValueChange={handleSeek}
            className="cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1 sm:gap-2">
            <Button variant="ghost" size="icon" onClick={togglePlay} className="h-10 w-10 sm:h-9 sm:w-9 text-white hover:bg-primary/20 touch-manipulation">
              {isPlaying ? <Pause className="h-5 w-5 sm:h-5 sm:w-5" /> : <Play className="h-5 w-5 sm:h-5 sm:w-5" />}
            </Button>

            <Button variant="ghost" size="icon" onClick={() => skip(-10)} className="h-10 w-10 sm:h-8 sm:w-8 text-white hover:bg-primary/20 touch-manipulation">
              <SkipBack className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => skip(10)} className="h-10 w-10 sm:h-8 sm:w-8 text-white hover:bg-primary/20 touch-manipulation">
              <SkipForward className="h-4 w-4" />
            </Button>

            <div className="hidden md:flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={toggleMute} className="h-8 w-8 text-white hover:bg-primary/20">
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </Button>
              <Slider
                value={[isMuted ? 0 : volume * 100]}
                max={100}
                step={1}
                onValueChange={handleVolumeChange}
                className="w-20 cursor-pointer"
              />
            </div>

            <span className="text-white text-[12px] sm:text-sm font-medium whitespace-nowrap">
              {formatVideoTime(played * duration)} / {formatVideoTime(duration)}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-10 w-10 sm:h-8 sm:w-8 text-white hover:bg-primary/20 touch-manipulation">
                  <Settings className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-background/95 backdrop-blur">
                <DropdownMenuLabel>Velocidade</DropdownMenuLabel>
                {speedOptions.map((speed) => (
                  <DropdownMenuItem
                    key={speed}
                    onClick={() => setPlaybackRate(speed)}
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

            <Button variant="ghost" size="icon" onClick={toggleFullscreen} className="h-10 w-10 sm:h-8 sm:w-8 text-white hover:bg-primary/20 touch-manipulation">
              <Maximize className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}