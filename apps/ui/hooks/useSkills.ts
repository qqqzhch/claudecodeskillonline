import { useEffect, useState } from "react";

export type Skill = {
  id: string;
  description: string;
};

export function useSkills(): {
  skills: Skill[];
  loading: boolean;
  error: string | null;
} {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/skills", { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load skills");
        return res.json();
      })
      .then((data) => {
        setSkills(data.skills || []);
        setLoading(false);
      })
      .catch((e) => {
        if (e.name !== "AbortError") {
          setError(e.message);
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, []);

  return { skills, loading, error };
}
