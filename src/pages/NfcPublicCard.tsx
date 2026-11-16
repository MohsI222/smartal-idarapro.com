import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { QrCode, Phone, MessageCircle, Globe, Linkedin, Facebook, Instagram, Mail, Share2, Download, User, Building2, Briefcase } from "lucide-react";
import { api } from "@/lib/api";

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
  logo_url?: string;
  profile_image_url?: string;
  is_active: number;
};

export function NfcPublicCard() {
  const { username } = useParams<{ username: string }>();
  const [card, setCard] = useState<NfcCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrCode, setQrCode] = useState("");

  useEffect(() => {
    loadCard();
  }, [username]);

  const loadCard = async () => {
    try {
      const res = await api<{ card: NfcCard }>(`/api/nfc/public/card/${username}`);
      setCard(res.card);
      // Generate QR code URL
      if (res.card) {
        setQrCode(`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(window.location.href)}`);
      }
    } catch (error) {
      console.error("[NFC] Error loading card:", error);
    } finally {
      setLoading(false);
    }
  };

  const handleShare = async () => {
    if (!card) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${card.full_name} - Digital Business Card`,
          url: window.location.href,
        });
      } catch (error) {
        console.error("[NFC] Share error:", error);
      }
    } else {
      // Fallback: copy to clipboard
      navigator.clipboard.writeText(window.location.href);
      alert("Link copied to clipboard!");
    }
  };

  const handleSaveContact = () => {
    if (!card) return;

    const vcard = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${card.full_name || ""}`,
      card.job_title ? `TITLE:${card.job_title}` : "",
      card.company_name ? `ORG:${card.company_name}` : "",
      card.whatsapp ? `TEL:${card.whatsapp}` : "",
      card.email ? `EMAIL:${card.email}` : "",
      card.website ? `URL:${card.website}` : "",
      "END:VCARD",
    ].filter(Boolean).join("\n");

    const blob = new Blob([vcard], { type: "text/vcard" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(card.full_name || "contact").replace(/\s+/g, "_")}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900 flex items-center justify-center">
        <div className="text-white text-xl">Loading...</div>
      </div>
    );
  }

  if (!card) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900 flex items-center justify-center">
        <Card className="bg-white/10 backdrop-blur-md border border-white/20 p-8 text-center">
          <h1 className="text-2xl font-bold text-white mb-4">Card Not Found</h1>
          <p className="text-white/80">This digital business card does not exist or has been deactivated.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900 text-white">
      {/* Header */}
      <div className="bg-black/20 backdrop-blur-md border-b border-white/10 py-4">
        <div className="max-w-4xl mx-auto px-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {card.profile_image_url && (
              <img
                src={card.profile_image_url}
                alt={card.full_name}
                className="w-12 h-12 rounded-full object-cover border-2 border-white/30"
              />
            )}
            <div>
              <h1 className="font-bold text-lg">{card.full_name}</h1>
              {card.job_title && <p className="text-sm text-white/70">{card.job_title}</p>}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleShare} disabled={!card}>
              <Share2 className="size-4 mr-2" />
              Share
            </Button>
            <Button variant="outline" size="sm" onClick={handleSaveContact} disabled={!card}>
              <Download className="size-4 mr-2" />
              Save Contact
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-4xl mx-auto px-4 py-12">
        <div className="grid gap-8 md:grid-cols-2">
          {/* Left: Profile */}
          <div className="space-y-6">
            {card.profile_image_url && (
              <Card className="bg-white/10 backdrop-blur-md border border-white/20 overflow-hidden">
                <CardContent className="p-0">
                  <img
                    src={card.profile_image_url}
                    alt={card.full_name}
                    className="w-full h-64 object-cover"
                  />
                </CardContent>
              </Card>
            )}

            <Card className="bg-white/10 backdrop-blur-md border border-white/20">
              <CardContent className="p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <User className="size-5 text-purple-300" />
                  <div>
                    <p className="text-sm text-white/70">Name</p>
                    <p className="font-semibold">{card.full_name}</p>
                  </div>
                </div>
                {card.job_title && (
                  <div className="flex items-center gap-3">
                    <Briefcase className="size-5 text-blue-300" />
                    <div>
                      <p className="text-sm text-white/70">Job Title</p>
                      <p className="font-semibold">{card.job_title}</p>
                    </div>
                  </div>
                )}
                {card.company_name && (
                  <div className="flex items-center gap-3">
                    <Building2 className="size-5 text-emerald-300" />
                    <div>
                      <p className="text-sm text-white/70">Company</p>
                      <p className="font-semibold">{card.company_name}</p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right: Actions & Links */}
          <div className="space-y-6">
            {/* Quick Actions */}
            <Card className="bg-white/10 backdrop-blur-md border border-white/20">
              <CardContent className="p-6 space-y-3">
                <h3 className="font-bold text-lg mb-4">Quick Actions</h3>
                {card.whatsapp && (
                  <Button
                    className="w-full bg-green-500 hover:bg-green-600 justify-start"
                    asChild
                  >
                    <a href={`https://wa.me/${card.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="size-5 mr-3" />
                      WhatsApp
                    </a>
                  </Button>
                )}
                {card.email && (
                  <Button
                    className="w-full bg-blue-500 hover:bg-blue-600 justify-start"
                    asChild
                  >
                    <a href={`mailto:${card.email}`}>
                      <Mail className="size-5 mr-3" />
                      Email
                    </a>
                  </Button>
                )}
                {card.whatsapp && (
                  <Button
                    className="w-full bg-purple-500 hover:bg-purple-600 justify-start"
                    asChild
                  >
                    <a href={`tel:${card.whatsapp}`}>
                      <Phone className="size-5 mr-3" />
                      Call
                    </a>
                  </Button>
                )}
                {!card.whatsapp && !card.email && (
                  <p className="text-white/60 text-sm text-center py-4">No contact information available</p>
                )}
              </CardContent>
            </Card>

            {/* Social Links */}
            <Card className="bg-white/10 backdrop-blur-md border border-white/20">
              <CardContent className="p-6 space-y-3">
                <h3 className="font-bold text-lg mb-4">Connect</h3>
                {card.website && (
                  <Button
                    className="w-full bg-white/10 hover:bg-white/20 justify-start"
                    asChild
                  >
                    <a href={card.website} target="_blank" rel="noopener noreferrer">
                      <Globe className="size-5 mr-3" />
                      Website
                    </a>
                  </Button>
                )}
                {card.linkedin && (
                  <Button
                    className="w-full bg-blue-600 hover:bg-blue-700 justify-start"
                    asChild
                  >
                    <a href={card.linkedin} target="_blank" rel="noopener noreferrer">
                      <Linkedin className="size-5 mr-3" />
                      LinkedIn
                    </a>
                  </Button>
                )}
                {card.facebook && (
                  <Button
                    className="w-full bg-blue-500 hover:bg-blue-600 justify-start"
                    asChild
                  >
                    <a href={card.facebook} target="_blank" rel="noopener noreferrer">
                      <Facebook className="size-5 mr-3" />
                      Facebook
                    </a>
                  </Button>
                )}
                {card.instagram && (
                  <Button
                    className="w-full bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 justify-start"
                    asChild
                  >
                    <a href={card.instagram} target="_blank" rel="noopener noreferrer">
                      <Instagram className="size-5 mr-3" />
                      Instagram
                    </a>
                  </Button>
                )}
              </CardContent>
            </Card>

            {/* QR Code */}
            <Card className="bg-white/10 backdrop-blur-md border border-white/20">
              <CardContent className="p-6 text-center">
                <h3 className="font-bold text-lg mb-4">Scan to Save</h3>
                {qrCode && (
                  <img
                    src={qrCode}
                    alt="QR Code"
                    className="w-48 h-48 mx-auto bg-white rounded-lg p-2"
                  />
                )}
                <p className="text-sm text-white/70 mt-4">
                  Scan this QR code to save contact
                </p>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Logo */}
        {card.logo_url && (
          <div className="mt-12 text-center">
            <img
              src={card.logo_url}
              alt="Company Logo"
              className="h-16 mx-auto object-contain opacity-80"
            />
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="bg-black/20 backdrop-blur-md border-t border-white/10 py-6 mt-12">
        <div className="max-w-4xl mx-auto px-4 text-center text-sm text-white/60">
          <p>Powered by Smart Al-Idara Pro</p>
        </div>
      </div>
    </div>
  );
}
