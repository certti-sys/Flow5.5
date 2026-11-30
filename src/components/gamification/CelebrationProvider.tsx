import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import {
  AchievementCelebrationModal,
  type CelebrationAchievement,
  type CelebrationItem,
} from "./AchievementCelebrationModal";

export interface CelebrationResult {
  newlyUnlocked?: CelebrationAchievement[];
  queue?: CelebrationAchievement[];
  xpGained?: number;
  xpFromAchievements?: number;
  newLevel?: number;
  totalXp?: number;
  levelUp?: boolean;
}

interface CelebrationContextValue {
  checkAndCelebrate: () => Promise<CelebrationResult | null>;
}

const CelebrationContext = createContext<CelebrationContextValue | null>(null);

export function useCelebration() {
  const ctx = useContext(CelebrationContext);
  if (!ctx) throw new Error("useCelebration deve ser usado dentro de CelebrationProvider");
  return ctx;
}

/**
 * Ponto único de celebração de gamificação.
 *
 * Antes, cada instância de `useGamification` checava conquistas por conta própria
 * e descartava o retorno — por isso o modal quase nunca aparecia. Aqui a checagem
 * é serializada e toda conquista/subida de nível vira um item de fila, exibido
 * num único modal, sem concorrência com o LevelUpModal antigo.
 */
export function CelebrationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [fila, setFila] = useState<CelebrationItem[]>([]);
  const filaDeChecagens = useRef<Promise<unknown>>(Promise.resolve());
  const fezAutoCheck = useRef(false);

  const celebrar = useCallback((resultado: CelebrationResult | null) => {
    if (!resultado) return;
    const itens: CelebrationItem[] = [];

    for (const a of resultado.queue ?? resultado.newlyUnlocked ?? []) {
      itens.push({
        type: "achievement",
        achievement: a,
        xpGained: a.xp_reward ?? 0,
        totalXp: resultado.totalXp,
      });
    }
    if (resultado.levelUp) {
      itens.push({
        type: "level",
        level: resultado.newLevel ?? 1,
        totalXp: resultado.totalXp ?? 0,
        xpGained: resultado.xpFromAchievements ?? resultado.xpGained ?? 0,
      });
    }

    if (itens.length) setFila((atual) => [...atual, ...itens]);
  }, []);

  const checkAndCelebrate = useCallback(async () => {
    if (!user) return null;

    // Serializa para que chamadas concorrentes (mount + conclusão de aula)
    // não se pisem e nenhuma seja descartada por um "isPending" local.
    const execucao = filaDeChecagens.current.then(async () => {
      try {
        const { data, error } = await supabase.functions.invoke("check-achievements");
        if (error) throw error;
        const resultado = (data ?? null) as CelebrationResult | null;
        celebrar(resultado);
        return resultado;
      } catch (erro) {
        console.error("Falha ao checar conquistas:", erro);
        return null;
      }
    });

    filaDeChecagens.current = execucao;
    return execucao as Promise<CelebrationResult | null>;
  }, [user, celebrar]);

  // Substitui o auto-check silencioso que existia em 4 instâncias de
  // useGamification e consumia as conquistas antes do aluno vê-las.
  useEffect(() => {
    if (user && !fezAutoCheck.current) {
      fezAutoCheck.current = true;
      void checkAndCelebrate();
    }
    if (!user) fezAutoCheck.current = false;
  }, [user, checkAndCelebrate]);

  const avancar = useCallback(() => setFila((atual) => atual.slice(1)), []);
  const verTrofeus = useCallback(() => {
    setFila([]);
    navigate("/perfil#conquistas");
  }, [navigate]);

  const valor = useMemo(() => ({ checkAndCelebrate }), [checkAndCelebrate]);
  const atual = fila[0] ?? null;

  return (
    <CelebrationContext.Provider value={valor}>
      {children}
      <AchievementCelebrationModal
        item={atual}
        open={!!atual}
        temProxima={fila.length > 1}
        onClose={avancar}
        onViewTrophies={verTrofeus}
      />
    </CelebrationContext.Provider>
  );
}
