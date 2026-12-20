import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";

export default function ScrollToTopButton() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    function updateVisibility() {
      setIsVisible(window.scrollY >= 240);
    }

    updateVisibility();
    window.addEventListener("scroll", updateVisibility, { passive: true });
    return () => window.removeEventListener("scroll", updateVisibility);
  }, []);

  if (!isVisible) return null;

  function scrollToTop() {
    window.scrollTo({ top: 0 });
  }

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label="Till toppen"
      className="fixed right-[calc(1rem+env(safe-area-inset-right))] bottom-[calc(1rem+env(safe-area-inset-bottom))] z-10 flex h-12 w-12 items-center justify-center rounded-full bg-forest text-white shadow-md transition-colors hover:bg-forest-deep dark:bg-sun dark:text-night dark:hover:bg-sun-deep"
    >
      <ArrowUp size={24} aria-hidden="true" />
    </button>
  );
}
