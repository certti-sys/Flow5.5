import { motion } from "framer-motion";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Trophy, Share2, Sparkles, Star, ArrowRight } from "lucide-react";
import { toast } from "sonner";

export interface CelebrationAchievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  criteria_type: string;
  criteria_value: number;
  xp_reward: number;
  order_index?: number;
  unlocked_at?: string;
  progress?: { current: number; target: number; percent: number };
  next?: { title: string; icon: string; target: number; missing: number } | null;
}

export type CelebrationItem =
  | {
      type: "achievement";
      achievement: CelebrationAchievement;
      xpGained: number;
      totalXp?: number;
    }
  | {
      type: "level";
      level: number;
      totalXp: number;
      xpGained: number;
    };

interface Props {
  item: CelebrationItem | null;
  open: boolean;
  temProxima: boolean;
  onClose: () => void;
  onViewTrophies: () => void;
}

export function AchievementCelebrationModal({ item, open, temProxima, onClose, onViewTrophies }: Props) {
  if (!item) return null;

  const eConquista = item.type === "achievement";
  const titulo = eConquista ? item.achievement.title : `Nível ${item.level}`;
  const descricao = eConquista
    ? item.achievement.description
    : "Você evoluiu na sua jornada de aprendizado. Continue assim!";
  const icone = eConquista ? item.achievement.icon : "🏆";
  const xp = item.xpGained || 0;
  const totalXp = item.totalXp ?? 0;
  const faltamProximoNivel = totalXp ? 100 - (totalXp % 100) : 100;

  const compartilhar = async () => {
    const texto = eConquista
      ? `Desbloquei a conquista "${titulo}" (+${xp} XP) na Flow Members!`
      : `Alcancei o nível ${item.level} na Flow Members!`;

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: "Minha conquista na Flow Members", text: texto });
        return;
      } catch {
        // Usuário cancelou o compartilhamento nativo: cai no clipboard.
      }
    }
    try {
      await navigator.clipboard.writeText(texto);
      toast.success("Texto copiado! Cole onde quiser compartilhar.");
    } catch {
      toast.error("Não foi possível copiar o texto.");
    }
  };

  const progresso = eConquista ? item.achievement.progress : undefined;
  const proxima = eConquista ? item.achievement.next : undefined;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-[420px] p-0 border-none bg-transparent shadow-none overflow-hidden">
        <motion.div
          initial={{ opacity: 0, scale: 0.82, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.9, y: 10 }}
          transition={{ type: "spring", damping: 18, stiffness: 280 }}
          className="relative rounded-[24px] border border-white/10 bg-[#0d0d10]/95 px-6 pb-6 pt-9 text-center backdrop-blur-xl"
        >
          {/* Raios radiais girando atrás da medalha */}
          <motion.div
            aria-hidden="true"
            animate={{ rotate: 360 }}
            transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
            className="pointer-events-none absolute left-1/2 top-[-70px] h-[300px] w-[300px] -translate-x-1/2 rounded-full opacity-60"
            style={{
              background:
                "repeating-conic-gradient(from 0deg, rgba(255,255,255,.09) 0deg 5deg, transparent 5deg 18deg)",
              maskImage: "radial-gradient(circle, transparent 22%, black 24%, transparent 72%)",
              WebkitMaskImage: "radial-gradient(circle, transparent 22%, black 24%, transparent 72%)",
            }}
          />

          <div className="relative mx-auto mb-4 h-28 w-28">
            <div className="absolute inset-0 rounded-full bg-primary/30 blur-2xl" />
            <motion.div
              aria-hidden="true"
              animate={{ y: [0, -6, 0] }}
              transition={{ duration: 3.5, repeat: Infinity, ease: "easeInOut" }}
              className="relative flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/20 bg-gradient-to-br from-white/20 via-white/5 to-black/40 shadow-[0_0_45px_hsl(var(--primary)/.35)]"
            >
              <span className="text-6xl drop-shadow-[0_4px_10px_rgba(0,0,0,.7)]">{icone}</span>
            </motion.div>
            <motion.span
              aria-hidden="true"
              animate={{ opacity: [0.3, 1, 0.3], scale: [0.8, 1.2, 0.8] }}
              transition={{ duration: 2.4, repeat: Infinity }}
              className="absolute right-0 top-0 text-amber-300"
            >
              <Star className="h-4 w-4 fill-current" />
            </motion.span>
            <motion.span
              aria-hidden="true"
              animate={{ opacity: [1, 0.3, 1] }}
              transition={{ duration: 1.8, repeat: Infinity }}
              className="absolute bottom-1 left-0 text-primary"
            >
              <Sparkles className="h-4 w-4" />
            </motion.span>
          </div>

          <DialogTitle asChild>
            <div>
              <span className="inline-block rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-white/60">
                {eConquista ? "Troféu desbloqueado" : "Nível aumentado"}
              </span>
              <h2 className="mt-3 text-[19px] font-bold leading-snug text-white">
                {eConquista ? (
                  <>
                    Você destravou <span className="text-primary">&ldquo;{titulo}&rdquo;</span>
                  </>
                ) : (
                  <>
                    Você chegou ao <span className="text-primary">nível {item.level}</span>
                  </>
                )}
              </h2>
            </div>
          </DialogTitle>

          <DialogDescription asChild>
            <p className="mt-1 text-[13px] text-white/55">{descricao}</p>
          </DialogDescription>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.25 }}
            role="status"
            aria-live="polite"
            className="mt-3 text-[26px] font-black tracking-tight text-emerald-400"
          >
            +{xp} XP
          </motion.div>

          {(progresso || totalXp > 0) && (
            <div className="mt-3 space-y-2">
              {progresso && (
                <p className="text-[12px] leading-relaxed text-white/60">
                  Progresso: <strong className="text-white">{progresso.current}/{progresso.target}</strong>
                  {proxima ? (
                    <>
                      {" · "}próximo: <strong className="text-white">{proxima.icon} {proxima.title}</strong>
                      {proxima.missing > 0 ? ` (faltam ${proxima.missing})` : ""}
                    </>
                  ) : null}
                </p>
              )}
              {totalXp > 0 && (
                <div className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-[11px] text-white/50">
                  Você já tem <strong className="text-white">{totalXp} XP</strong> no total.
                  Faltam <strong className="text-white">{faltamProximoNivel} XP</strong> para o próximo nível.
                </div>
              )}
            </div>
          )}

          <div className="mt-5 space-y-2">
            <Button
              type="button"
              variant="outline"
              onClick={compartilhar}
              className="h-11 w-full gap-2 rounded-[10px] border-emerald-300/30 bg-emerald-300/10 font-bold text-emerald-200 hover:bg-emerald-300/20"
            >
              <Share2 className="h-4 w-4" /> Compartilhar conquista
            </Button>
            <Button
              type="button"
              onClick={onViewTrophies}
              className="h-11 w-full gap-2 rounded-[10px] bg-emerald-500 font-bold text-emerald-950 hover:bg-emerald-400"
            >
              <Trophy className="h-4 w-4" /> Ver meus troféus
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              className="h-11 w-full gap-2 rounded-[10px] bg-white/5 font-bold text-white/70 hover:bg-white/10 hover:text-white"
            >
              {temProxima ? "Próxima" : "Continuar"}
              {temProxima && <ArrowRight className="h-4 w-4" />}
            </Button>
          </div>
        </motion.div>
      </DialogContent>
    </Dialog>
  );
}
