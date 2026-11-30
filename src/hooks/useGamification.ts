import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "./useAuth";

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  criteria_type: string;
  criteria_value: number;
  xp_reward: number;
  order_index: number;
}

export interface UserAchievement {
  id: string;
  achievement_id: string;
  unlocked_at: string;
  achievement: Achievement;
}

export interface UserStats {
  id: string;
  user_id: string;
  total_xp: number;
  level: number;
  current_streak: number;
  best_streak: number;
  last_activity_date: string | null;
  lessons_today: number;
}

/**
 * Leitura de gamificação. A checagem/concessão de conquistas e a celebração
 * ficaram em `CelebrationProvider` — havia 4 instâncias deste hook checando e
 * descartando o resultado, o que fazia o popup nunca aparecer.
 */
export const useGamification = () => {
  const { user } = useAuth();

  const { data: userStats, isLoading: statsLoading } = useQuery({
    queryKey: ["userStats", user?.id],
    queryFn: async () => {
      if (!user) return null;

      const { data, error } = await supabase
        .from("user_stats")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error && error.code !== "PGRST116") throw error;
      return data as UserStats | null;
    },
    enabled: !!user,
  });

  const { data: achievements, isLoading: achievementsLoading } = useQuery({
    queryKey: ["achievements"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("achievements")
        .select("*")
        .order("order_index");

      if (error) throw error;
      return data as Achievement[];
    },
  });

  const { data: userAchievements, isLoading: userAchievementsLoading } = useQuery({
    queryKey: ["userAchievements", user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from("user_achievements")
        .select(`
          id,
          achievement_id,
          unlocked_at,
          achievement:achievements (*)
        `)
        .eq("user_id", user.id)
        .order("unlocked_at", { ascending: false });

      if (error) throw error;
      return (data || []) as unknown as UserAchievement[];
    },
    enabled: !!user,
  });

  const getXpProgress = () => {
    if (!userStats) return { current: 0, required: 100, percentage: 0 };

    const currentLevelXp = (userStats.level - 1) * 100;
    const xpInCurrentLevel = userStats.total_xp - currentLevelXp;

    return {
      current: xpInCurrentLevel,
      required: 100,
      percentage: Math.min(100, (xpInCurrentLevel / 100) * 100),
    };
  };

  const isAchievementUnlocked = (achievementId: string) =>
    userAchievements?.some((ua) => ua.achievement_id === achievementId) || false;

  return {
    userStats,
    achievements,
    userAchievements,
    isLoading: statsLoading || achievementsLoading || userAchievementsLoading,
    getXpProgress,
    isAchievementUnlocked,
  };
};
