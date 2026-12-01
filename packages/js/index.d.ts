export interface ChopImage {
  kind: "photo" | "illustration" | "ai-generated";
  license: "CC0-1.0" | "public-domain";
  credit: string;
  alt?: string;
  source_url?: string;
  urls: { thumb: string; medium: string; large: string };
}

export interface Food {
  slug: string;
  name: string;
  category: string;
  aliases?: { name: string; language?: string }[];
  eaten_in?: string[];
  description?: string;
  main_ingredients?: string[];
  served_with?: string[];
  tags?: string[];
  images: ChopImage[];
  verified: boolean;
}

export function search(
  query: string,
  options?: { limit?: number; category?: string; country?: string },
): Food[];
export function get(slug: string): Food | null;
export function allFoods(): Food[];
export const categories: Readonly<Record<string, string>>;
export const meta: Readonly<Record<string, unknown>>;
