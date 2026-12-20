import { CATEGORIES } from "../lib/categories";
import type { Category } from "../types";

interface CategoryChipsProps {
  activeCategoryId?: string;
  onSelect: (category: Category) => void;
}

export default function CategoryChips({ activeCategoryId, onSelect }: CategoryChipsProps) {
  return (
    <div className="flex flex-wrap gap-2 pb-2">
      {CATEGORIES.map((category) => {
        const isActive = category.id === activeCategoryId;
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onSelect(category)}
            aria-pressed={isActive}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-2 font-display text-sm font-semibold transition active:scale-95 md:flex-none md:px-3 ${isActive
              ? "bg-forest text-white"
              : "bg-white text-forest hover:bg-forest/10 dark:bg-night-card dark:text-sun dark:hover:bg-forest/20"
              }`}
          >
            <span aria-hidden="true">{category.emoji}</span>
            {category.label}
          </button>
        );
      })}
    </div>
  );
}
