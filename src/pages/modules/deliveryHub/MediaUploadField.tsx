/** حقل وسائط اختياري (رابط أو رفع ملف) — Delivery Hub media field for logo/banner/product image/video. */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { UploadCloud, X, Loader2 } from "lucide-react";
import { compressImageUnder100KB } from "@/lib/imageUtils";
import { uploadToCloudinary } from "@/lib/cloudinaryClient";

const MAX_IMAGE_MB = 10;
const MAX_VIDEO_MB = parseInt(process.env.VITE_MAX_VIDEO_MB || '50', 10);

function isVideoSrc(value: string): boolean {
  if (!value) return false;
  // Check if it's a direct video URL (mp4, webm, ogg) or Cloudinary video URL
  return /\.(mp4|webm|ogg)(\?.*)?$/i.test(value) || 
         value.includes('/video/upload/') ||
         value.startsWith('data:video');
}

function toEmbedVideoUrl(url: string): string {
  // Convert YouTube URLs to embed format
  const youtubePatterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{6,})/,
    /youtube\.com\/shorts\/([\w-]{6,})/,
  ];
  for (const pattern of youtubePatterns) {
    const match = url.match(pattern);
    if (match) {
      return `https://www.youtube.com/embed/${match[1]}`;
    }
  }
  return url;
}

export function MediaUploadField({
  label,
  value,
  onChange,
  kind,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (url: string) => void;
  kind: "image" | "video";
  /** اختياري: يظهر فقط عند إفراغ الحقل، حتى لا يخفي روابط base64 الطويلة بعد الرفع */
  placeholder?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const maxMb = kind === "image" ? MAX_IMAGE_MB : MAX_VIDEO_MB;
  const isUploadedFile = value.startsWith("data:");

  async function handleFile(file: File | null) {
    if (!file) return;
    const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
    if (file.size > maxMb * 1024 * 1024) {
      toast.error(`الملف كبير جداً (${fileSizeMB} MB) — الحد الأقصى ${maxMb} ميجابايت`);
      return;
    }
    setBusy(true);
    try {
      let result: string;
      if (kind === "image") {
        // Compress image to under 100KB and upload to Cloudinary
        const compressedBlob = await compressImageUnder100KB(file);
        const compressedFile = new File([compressedBlob], file.name, { type: 'image/jpeg' });
        result = await uploadToCloudinary(compressedFile, 'delivery-hub');
        toast.success("تم رفع الصورة بنجاح");
      } else {
        // For videos, upload directly to Cloudinary
        result = await uploadToCloudinary(file, 'delivery-hub-videos');
        toast.success("تم رفع الفيديو بنجاح");
      }
      onChange(result);
      setPreviewError(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "تعذر معالجة الملف");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <Label>{label} (اختياري)</Label>
      <div className="flex gap-2">
        <Input
          value={isUploadedFile ? "" : value}
          onChange={(e) => {
            onChange(e.target.value);
            setPreviewError(false);
          }}
          placeholder={isUploadedFile ? "تم رفع ملف ✅ — أو الصق رابطاً جديداً لاستبداله" : placeholder ?? "https://..."}
          className="flex-1"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
          رفع ملف
        </Button>
        {value && (
          <Button type="button" variant="outline" size="sm" onClick={() => { onChange(""); setPreviewError(false); }} title="إزالة">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={kind === "image" ? "image/*" : "video/*"}
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      {value && kind === "image" && (
        <img 
          src={value} 
          alt="معاينة" 
          className="h-28 w-full rounded-lg object-cover border border-slate-800"
          onError={() => setPreviewError(true)}
        />
      )}
      {value && kind === "video" && isVideoSrc(value) && !previewError && (
        <video 
          src={value} 
          controls 
          preload="metadata"
          className="h-40 w-full rounded-lg border border-slate-800 bg-black"
          onError={() => setPreviewError(true)}
        />
      )}
      {value && kind === "video" && !isVideoSrc(value) && !previewError && (
        <div className="h-40 w-full rounded-lg border border-slate-800 bg-black overflow-hidden">
          <iframe
            src={toEmbedVideoUrl(value)}
            title="معاينة الفيديو"
            className="h-full w-full"
            allow="autoplay; encrypted-media"
            allowFullScreen
            onError={() => setPreviewError(true)}
          />
        </div>
      )}
      {previewError && (
        <div className="h-40 w-full rounded-lg border border-slate-800 bg-slate-900 flex items-center justify-center text-slate-400 text-sm">
          <p>فشل تحميل المعاينة - الرابط قد يكون غير صالح</p>
        </div>
      )}
    </div>
  );
}
