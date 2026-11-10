import { useEffect, useState } from "react";

interface AdBanner {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  linkUrl: string;
  backgroundColor: string;
  textColor: string;
  position: "top" | "bottom" | "sidebar";
}

const DEFAULT_BANNERS: AdBanner[] = [
  {
    id: "1",
    title: "تخفيضات خاصة",
    description: "وفر حتى 50% على اشتراكاتك السنوية",
    imageUrl: "/images/banners/discount.jpg",
    linkUrl: "/pricing",
    backgroundColor: "linear-gradient(135deg, #667eea 0%, #764ba2 100%)",
    textColor: "#ffffff",
    position: "top"
  },
  {
    id: "2",
    title: "ميزات جديدة",
    description: "اكتشف أحدث أدوات إدارة المخزون",
    imageUrl: "/images/banners/features.jpg",
    linkUrl: "/features",
    backgroundColor: "linear-gradient(135deg, #f093fb 0%, #f5576c 100%)",
    textColor: "#ffffff",
    position: "bottom"
  }
];

interface StoreAdsBannerProps {
  position?: "top" | "bottom" | "sidebar";
  banners?: AdBanner[];
  enabled?: boolean;
}

export function StoreAdsBanner({ 
  position = "top", 
  banners = DEFAULT_BANNERS,
  enabled = true 
}: StoreAdsBannerProps) {
  const [currentBanner, setCurrentBanner] = useState(0);
  const [isVisible, setIsVisible] = useState(true);

  const filteredBanners = banners.filter(b => b.position === position);

  useEffect(() => {
    if (!enabled || filteredBanners.length <= 1) return;

    const interval = setInterval(() => {
      setCurrentBanner((prev) => (prev + 1) % filteredBanners.length);
    }, 8000); // Rotate every 8 seconds

    return () => clearInterval(interval);
  }, [enabled, filteredBanners.length]);

  if (!enabled || filteredBanners.length === 0) return null;

  const banner = filteredBanners[currentBanner];

  return (
    <div 
      className="relative overflow-hidden rounded-lg shadow-lg cursor-pointer transform transition-all duration-300 hover:scale-[1.02]"
      style={{
        background: banner.backgroundColor,
        color: banner.textColor,
        minHeight: position === "sidebar" ? "300px" : "120px"
      }}
      onClick={() => {
        if (banner.linkUrl) {
          window.open(banner.linkUrl, "_blank");
        }
      }}
    >
      <button
        onClick={(e) => {
          e.stopPropagation();
          setIsVisible(false);
        }}
        className="absolute top-2 right-2 p-1 rounded-full bg-black/20 hover:bg-black/40 transition-colors"
        style={{ color: banner.textColor }}
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>

      <div className="flex items-center justify-between h-full p-4">
        <div className="flex-1">
          <h3 className="text-lg font-bold mb-1">{banner.title}</h3>
          <p className="text-sm opacity-90">{banner.description}</p>
        </div>

        {banner.imageUrl && (
          <div className="ml-4 flex-shrink-0">
            <img
              src={banner.imageUrl}
              alt={banner.title}
              className="h-16 w-16 object-cover rounded-lg"
              loading="lazy"
            />
          </div>
        )}
      </div>

      {filteredBanners.length > 1 && (
        <div className="absolute bottom-2 left-1/2 transform -translate-x-1/2 flex gap-1">
          {filteredBanners.map((_, index) => (
            <div
              key={index}
              className={`w-2 h-2 rounded-full transition-all ${
                index === currentBanner ? "bg-white scale-125" : "bg-white/50"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
