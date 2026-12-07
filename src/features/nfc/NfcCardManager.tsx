import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Upload, QrCode, Smartphone, Save, Eye, X, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { getPublicOrigin } from "@/lib/publicOrigin";
import QRCodeLib from "qrcode";

type NfcCard = {
  id: string;
  username: string;
  full_name: string;
  job_title?: string;
  company_name?: string;
  whatsapp?: string;
  email?: string;
  website?: string;
  instagram?: string;
  facebook?: string;
  linkedin?: string;
  tiktok?: string;
  snapchat?: string;
  twitter?: string;
  youtube?: string;
  custom_link_1_name?: string;
  custom_link_1_url?: string;
  custom_link_2_name?: string;
  custom_link_2_url?: string;
  cv_url?: string;
  certificates_url?: string;
  logo_url?: string;
  profile_image_url?: string;
  qr_code_url?: string;
  is_active: number;
  created_at: string;
  updated_at: string;
};

export function NfcCardManager() {
  const { token } = useAuth();
  const [card, setCard] = useState<NfcCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [autoQrCode, setAutoQrCode] = useState("");

  // Form state
  const [formData, setFormData] = useState({
    full_name: "",
    job_title: "",
    company_name: "",
    whatsapp: "",
    email: "",
    website: "",
    instagram: "",
    facebook: "",
    linkedin: "",
    tiktok: "",
    snapchat: "",
    twitter: "",
    youtube: "",
    custom_link_1_name: "",
    custom_link_1_url: "",
    custom_link_2_name: "",
    custom_link_2_url: "",
    cv_url: "",
    certificates_url: "",
  });

  const [logoImage, setLogoImage] = useState<string>("");
  const [profileImage, setProfileImage] = useState<string>("");
  const [qrCodeImage, setQrCodeImage] = useState<string>("");

  const randomString = (length: number) => {
    return Math.random().toString(36).substring(2, 2 + length);
  };

  useEffect(() => {
    loadCard();
  }, [token]);

  // Generate auto QR code when card username changes
  useEffect(() => {
    if (card?.username) {
      const origin = typeof window !== 'undefined' ? window.location.origin : getPublicOrigin();
      const cardUrl = `${origin}/card/${card.username}`;
      QRCodeLib.toDataURL(cardUrl, { width: 300, margin: 2, color: { dark: "#0f172a", light: "#ffffff" } })
        .then((url) => setAutoQrCode(url))
        .catch((err) => console.error("[NFC] Failed to generate auto QR:", err));
    }
  }, [card?.username]);

  const loadCard = async () => {
    if (!token) return;
    try {
      const res = await api<{ card: NfcCard | null }>("/api/nfc/my-card", { token });
      setCard(res.card);
      if (res.card) {
        setFormData({
          full_name: res.card.full_name || "",
          job_title: res.card.job_title || "",
          company_name: res.card.company_name || "",
          whatsapp: res.card.whatsapp || "",
          email: res.card.email || "",
          website: res.card.website || "",
          instagram: res.card.instagram || "",
          facebook: res.card.facebook || "",
          linkedin: res.card.linkedin || "",
          tiktok: res.card.tiktok || "",
          snapchat: res.card.snapchat || "",
          twitter: res.card.twitter || "",
          youtube: res.card.youtube || "",
          custom_link_1_name: res.card.custom_link_1_name || "",
          custom_link_1_url: res.card.custom_link_1_url || "",
          custom_link_2_name: res.card.custom_link_2_name || "",
          custom_link_2_url: res.card.custom_link_2_url || "",
          cv_url: res.card.cv_url || "",
          certificates_url: res.card.certificates_url || "",
        });
        setLogoImage(res.card.logo_url || "");
        setProfileImage(res.card.profile_image_url || "");
        setQrCodeImage(res.card.qr_code_url || "");
      }
    } catch (error) {
      console.error("[NFC] Error loading card:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateCard = async () => {
    if (!token) return;
    setSaving(true);
    try {
      const username = formData.full_name.toLowerCase().replace(/[^a-z0-9]/g, "") + randomString(4);
      const res = await api<{ card: NfcCard }>("/api/nfc/my-card", {
        method: "POST",
        token,
        body: JSON.stringify({
          username,
          ...formData,
        }),
      });
      setCard(res.card);
      // Update form data with saved card data
      setFormData({
        full_name: res.card.full_name,
        job_title: res.card.job_title || "",
        company_name: res.card.company_name || "",
        whatsapp: res.card.whatsapp || "",
        email: res.card.email || "",
        website: res.card.website || "",
        instagram: res.card.instagram || "",
        facebook: res.card.facebook || "",
        linkedin: res.card.linkedin || "",
        tiktok: res.card.tiktok || "",
        snapchat: res.card.snapchat || "",
        twitter: res.card.twitter || "",
        custom_link_1_name: res.card.custom_link_1_name || "",
        custom_link_1_url: res.card.custom_link_1_url || "",
        custom_link_2_name: res.card.custom_link_2_name || "",
        custom_link_2_url: res.card.custom_link_2_url || "",
      });
      setLogoImage(res.card.logo_url || "");
      setProfileImage(res.card.profile_image_url || "");
      setQrCodeImage(res.card.qr_code_url || "");
      toast.success("Card created successfully!");
    } catch (error: any) {
      toast.error(error.error || "Failed to create card");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCard = async () => {
    if (!token) return;
    setSaving(true);
    try {
      console.log("[NFC] Saving card with data:", formData);
      const res = await api<{ card: NfcCard }>("/api/nfc/my-card", {
        method: "PUT",
        token,
        body: JSON.stringify(formData),
      });
      console.log("[NFC] Card saved successfully:", res.card);
      setCard(res.card);
      // Update form data with saved card data
      setFormData({
        full_name: res.card.full_name,
        job_title: res.card.job_title || "",
        company_name: res.card.company_name || "",
        whatsapp: res.card.whatsapp || "",
        email: res.card.email || "",
        website: res.card.website || "",
        instagram: res.card.instagram || "",
        facebook: res.card.facebook || "",
        linkedin: res.card.linkedin || "",
        tiktok: res.card.tiktok || "",
        snapchat: res.card.snapchat || "",
        twitter: res.card.twitter || "",
        custom_link_1_name: res.card.custom_link_1_name || "",
        custom_link_1_url: res.card.custom_link_1_url || "",
        custom_link_2_name: res.card.custom_link_2_name || "",
        custom_link_2_url: res.card.custom_link_2_url || "",
      });
      setLogoImage(res.card.logo_url || "");
      setProfileImage(res.card.profile_image_url || "");
      setQrCodeImage(res.card.qr_code_url || "");
      toast.success(card ? "Card updated successfully!" : "Card created successfully!");
    } catch (error) {
      console.error("[NFC] Error saving card:", error);
      toast.error("Failed to save card");
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token) return;

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = reader.result as string;
      setSaving(true);
      try {
        const res = await api<{ card: NfcCard }>("/api/nfc/my-card/logo", {
          method: "POST",
          token,
          body: JSON.stringify({ image: base64 }),
        });
        setCard(res.card);
        setLogoImage(res.card.logo_url || "");
        toast.success("Logo uploaded successfully!");
      } catch (error) {
        toast.error("Failed to upload logo");
      } finally {
        setSaving(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleProfileImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token) return;

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = reader.result as string;
      setSaving(true);
      try {
        const res = await api<{ card: NfcCard }>("/api/nfc/my-card/profile-image", {
          method: "POST",
          token,
          body: JSON.stringify({ image: base64 }),
        });
        setCard(res.card);
        setProfileImage(res.card.profile_image_url || "");
        toast.success("Profile image uploaded successfully!");
      } catch (error) {
        toast.error("Failed to upload profile image");
      } finally {
        setSaving(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleQrCodeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token) return;

    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = reader.result as string;
      setSaving(true);
      try {
        const res = await api<{ card: NfcCard }>("/api/nfc/my-card/qr-code", {
          method: "POST",
          token,
          body: JSON.stringify({ image: base64 }),
        });
        setCard(res.card);
        setQrCodeImage(res.card.qr_code_url || "");
        toast.success("QR code uploaded successfully!");
      } catch (error) {
        console.error("[NFC] Failed to upload QR code:", error);
        toast.error("Failed to upload QR code");
      } finally {
        setSaving(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePreview = () => {
    if (card && card.username) {
      // Use window.location.origin for preview to avoid cross-origin iframe issues in development
      const origin = typeof window !== 'undefined' ? window.location.origin : getPublicOrigin();
      setPreviewUrl(`${origin}/card/${card.username}`);
      setShowPreview(true);
    } else {
      alert("Please save your card first to generate a preview URL");
    }
  };

  const handleToggleActive = async () => {
    if (!token || !card) return;
    setSaving(true);
    try {
      const res = await api<{ card: NfcCard }>("/api/nfc/my-card/toggle-active", {
        method: "PUT",
        token,
      });
      setCard(res.card);
      toast.success(res.card.is_active === 1 ? "Card activated!" : "Card deactivated!");
    } catch (error) {
      toast.error("Failed to toggle card status");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-8 animate-spin text-orange-500" />
      </div>
    );
  }

  if (!card) {
    return (
      <Card className="bg-gradient-to-br from-purple-600 to-blue-600 border-0">
        <CardContent className="p-8 text-center">
          <Smartphone className="size-16 mx-auto mb-4 text-white/80" />
          <h3 className="text-2xl font-bold text-white mb-2">Create Your NFC Business Card</h3>
          <p className="text-white/80 mb-6">
            Get a smart digital business card with QR code and NFC support
          </p>
          <Button
            size="lg"
            className="bg-white text-purple-600 hover:bg-white/90"
            onClick={handleCreateCard}
            disabled={saving}
          >
            {saving ? <Loader2 className="size-4 animate-spin mr-2" /> : <QrCode className="size-4 mr-2" />}
            Create Card
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Smart NFC Business Card</h2>
          <p className="text-slate-400">Manage your digital business card</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handlePreview}>
            <Eye className="size-4 mr-2" />
            Preview
          </Button>
          <Button
            variant={card.is_active === 1 ? "outline" : "default"}
            size="sm"
            onClick={handleToggleActive}
            disabled={saving}
          >
            {card.is_active === 1 ? "Active" : "Inactive"}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Form */}
        <Card className="bg-[#121214] border border-slate-800">
          <CardHeader>
            <CardTitle className="text-white">Card Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="text-slate-300">Full Name</Label>
              <Input
                value={formData.full_name}
                onChange={(e) => setFormData({ ...formData, full_name: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Job Title</Label>
              <Input
                value={formData.job_title}
                onChange={(e) => setFormData({ ...formData, job_title: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Company Name</Label>
              <Input
                value={formData.company_name}
                onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">WhatsApp</Label>
              <Input
                value={formData.whatsapp}
                onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Email</Label>
              <Input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Website</Label>
              <Input
                value={formData.website}
                onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Instagram</Label>
              <Input
                value={formData.instagram}
                onChange={(e) => setFormData({ ...formData, instagram: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Facebook</Label>
              <Input
                value={formData.facebook}
                onChange={(e) => setFormData({ ...formData, facebook: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">LinkedIn</Label>
              <Input
                value={formData.linkedin}
                onChange={(e) => setFormData({ ...formData, linkedin: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">TikTok</Label>
              <Input
                value={formData.tiktok}
                onChange={(e) => setFormData({ ...formData, tiktok: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Snapchat</Label>
              <Input
                value={formData.snapchat}
                onChange={(e) => setFormData({ ...formData, snapchat: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">Twitter (X)</Label>
              <Input
                value={formData.twitter}
                onChange={(e) => setFormData({ ...formData, twitter: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
              />
            </div>
            <div>
              <Label className="text-slate-300">YouTube</Label>
              <Input
                value={formData.youtube}
                onChange={(e) => setFormData({ ...formData, youtube: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="https://youtube.com/@yourchannel"
              />
            </div>
            <div>
              <Label className="text-slate-300">CV / Resume URL</Label>
              <Input
                value={formData.cv_url}
                onChange={(e) => setFormData({ ...formData, cv_url: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="https://drive.google.com/file/d/..."
              />
            </div>
            <div>
              <Label className="text-slate-300">Certificates URL</Label>
              <Input
                value={formData.certificates_url}
                onChange={(e) => setFormData({ ...formData, certificates_url: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="https://drive.google.com/folder/d/..."
              />
            </div>
            <div>
              <Label className="text-slate-300">Custom Link 1 Name</Label>
              <Input
                value={formData.custom_link_1_name}
                onChange={(e) => setFormData({ ...formData, custom_link_1_name: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="e.g., My Website"
              />
            </div>
            <div>
              <Label className="text-slate-300">Custom Link 1 URL</Label>
              <Input
                value={formData.custom_link_1_url}
                onChange={(e) => setFormData({ ...formData, custom_link_1_url: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="https://example.com"
              />
            </div>
            <div>
              <Label className="text-slate-300">Custom Link 2 Name</Label>
              <Input
                value={formData.custom_link_2_name}
                onChange={(e) => setFormData({ ...formData, custom_link_2_name: e.target.value })}
                className="bg/black/40 border-slate-700 text-white"
                placeholder="e.g., My App"
              />
            </div>
            <div>
              <Label className="text-slate-300">Custom Link 2 URL</Label>
              <Input
                value={formData.custom_link_2_url}
                onChange={(e) => setFormData({ ...formData, custom_link_2_url: e.target.value })}
                className="bg-black/40 border-slate-700 text-white"
                placeholder="https://example.com"
              />
            </div>
            <Button
              className="w-full bg-gradient-to-r from-purple-600 to-blue-600 hover:from-purple-700 hover:to-blue-700"
              onClick={handleUpdateCard}
              disabled={saving}
            >
              {saving ? <Loader2 className="size-4 animate-spin mr-2" /> : <Save className="size-4 mr-2" />}
              Save Changes
            </Button>
          </CardContent>
        </Card>

        {/* Images */}
        <Card className="bg-[#121214] border border-slate-800">
          <CardHeader>
            <CardTitle className="text-white">Branding</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div>
              <Label className="text-slate-300 mb-2 block">Company Logo</Label>
              <div className="flex items-center gap-4">
                {logoImage && (
                  <img
                    src={logoImage}
                    alt="Logo"
                    className="w-20 h-20 object-cover rounded-lg border border-slate-700"
                  />
                )}
                <div className="flex-1">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoUpload}
                    className="bg-black/40 border-slate-700 text-white"
                  />
                </div>
              </div>
            </div>
            <div>
              <Label className="text-slate-300 mb-2 block">Profile Image</Label>
              <div className="flex items-center gap-4">
                {profileImage && (
                  <img
                    src={profileImage}
                    alt="Profile"
                    className="w-20 h-20 object-cover rounded-full border border-slate-700"
                  />
                )}
                <div className="flex-1">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={handleProfileImageUpload}
                    className="bg-black/40 border-slate-700 text-white"
                  />
                </div>
              </div>
            </div>
            <div>
              <Label className="text-slate-300 mb-2 block">QR Code</Label>
              <div className="flex items-center gap-4">
                {qrCodeImage && (
                  <img
                    src={qrCodeImage}
                    alt="QR Code"
                    className="w-20 h-20 object-cover rounded-lg border border-slate-700"
                  />
                )}
                <div className="flex-1">
                  <Input
                    type="file"
                    accept="image/*"
                    onChange={handleQrCodeUpload}
                    className="bg-black/40 border-slate-700 text-white"
                  />
                </div>
              </div>
            </div>
            <div className="p-4 bg-black/40 rounded-lg border border-slate-700">
              <p className="text-sm text-slate-400 mb-2">Your Card URL:</p>
              <p className="text-emerald-400 font-mono text-sm break-all">
                {card.username ? `${typeof window !== 'undefined' ? window.location.origin : getPublicOrigin()}/card/${card.username}` : "URL will be available after card creation"}
              </p>
            </div>
            {autoQrCode && (
              <div className="p-4 bg-black/40 rounded-lg border border-slate-700">
                <p className="text-sm text-slate-400 mb-2">Card QR Code:</p>
                <div className="flex justify-center">
                  <img src={autoQrCode} alt="Card QR Code" className="w-48 h-48 bg-white rounded-lg p-2" />
                </div>
                <p className="text-xs text-slate-500 mt-2 text-center">Scan to view your digital card</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
          <Card className="bg-[#121214] border border-slate-800 max-w-2xl w-full max-h-[90vh] overflow-auto">
            <CardHeader className="flex items-center justify-between">
              <CardTitle className="text-white">Card Preview</CardTitle>
              <Button variant="ghost" size="icon" onClick={() => setShowPreview(false)}>
                <X className="size-4 text-white" />
              </Button>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <p className="text-slate-400 text-sm">Click below to open card in new tab:</p>
                <Button 
                  onClick={() => window.open(previewUrl, '_blank')}
                  className="w-full"
                >
                  Open Card Preview
                </Button>
                <iframe
                  src={previewUrl}
                  className="w-full h-[600px] border border-slate-700 rounded-lg"
                  title="Card Preview"
                  sandbox="allow-same-origin allow-scripts allow-popups"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
