import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Download, Layers, X, Camera, Info, Calendar, Check, Lock } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { useBooth, type Photo } from "@/lib/photobooth-context";
import { generatePhotoStrip } from "@/lib/strip-generator";
import { createBurstCollage } from "@/lib/burst-generator";
import { exportOrShareImage } from "@/lib/media-export";

export const Route = createFileRoute("/gallery")({
  head: () => ({
    meta: [
      { title: "Gallery — Open Booth" },
      {
        name: "description",
        content: "Browse captured photos and download retro photobooth strips.",
      },
      { property: "og:title", content: "Gallery — Open Booth" },
      {
        property: "og:description",
        content: "Browse captured photos and download retro photobooth strips.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GalleryPage,
});

function GalleryPage() {
  const { photos, settings, getRetakesRemaining } = useBooth();

  // Strip preview state (auto-generated from the saved strip photos)
  const [stripPreviewUrl, setStripPreviewUrl] = useState<string | null>(null);
  const [stripError, setStripError] = useState(false);
  const [isGeneratingStrip, setIsGeneratingStrip] = useState(false);
  const [isDownloadingStrip, setIsDownloadingStrip] = useState(false);

  // Modal states
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [stripModalUrl, setStripModalUrl] = useState<string | null>(null);
  const [isGeneratingBurst, setIsGeneratingBurst] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Keep photos ordered chronologically (Slot 1 -> Slot 4) to match the strip
  const orderedPhotos = [...photos].sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0));

  useEffect(() => {
    if (photos.length === 0) {
      setStripPreviewUrl(null);
      setStripError(false);
      setIsGeneratingStrip(false);
      return;
    }

    let cancelled = false;
    setIsGeneratingStrip(true);
    setStripError(false);

    generatePhotoStrip({
      photos,
      settings,
      format: settings?.format || "png",
    })
      .then((dataUrl) => {
        if (!cancelled) {
          setStripPreviewUrl(dataUrl);
        }
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) {
          setStripError(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsGeneratingStrip(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [photos, settings]);

  const handleRetryStrip = async () => {
    if (photos.length === 0) return;
    try {
      setIsGeneratingStrip(true);
      setStripError(false);
      const dataUrl = await generatePhotoStrip({
        photos,
        settings,
        format: settings?.format || "png",
      });
      setStripPreviewUrl(dataUrl);
    } catch (err) {
      console.error(err);
      setStripError(true);
      toast.error("Failed to generate photo strip");
    } finally {
      setIsGeneratingStrip(false);
    }
  };

  const handleCreateBurst = async () => {
    if (photos.length === 0) {
      toast.error("Take some photos first!");
      return;
    }
    try {
      setIsGeneratingBurst(true);
      const burstUrl = await createBurstCollage(photos);
      setStripModalUrl(burstUrl);
      toast.success("Motion burst montage generated!");
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate burst montage");
    } finally {
      setIsGeneratingBurst(false);
    }
  };

  const handleShareOrSave = async (
    dataUrl: string,
    filename: string,
    title?: string,
    onSuccess?: () => void,
    action?: "auto" | "download" | "share",
  ) => {
    try {
      const userTitle = (title ?? settings?.title ?? "").trim();
      const res = await exportOrShareImage({
        dataUrl,
        filename,
        ...(userTitle ? { title: userTitle } : {}),
        ...(action ? { action } : {}),
      });
      if (res === "shared") {
        toast.success("Opened share sheet / Saved");
      } else if (res === "saved") {
        toast.success("Saved to Pictures / Photos");
      } else {
        toast.success("Photo downloaded");
      }
      onSuccess?.();
    } catch {
      toast.error("Failed to export photo");
    }
  };

  const handleDownloadStrip = async (urlOverride?: string) => {
    let targetUrl = urlOverride ?? stripPreviewUrl;
    if (!targetUrl && photos.length > 0) {
      try {
        setIsGeneratingStrip(true);
        targetUrl = await generatePhotoStrip({
          photos,
          settings,
          format: settings?.format || "png",
        });
        setStripPreviewUrl(targetUrl);
      } catch (err) {
        console.error(err);
        toast.error("Failed to generate photo strip");
        return;
      } finally {
        setIsGeneratingStrip(false);
      }
    }
    if (!targetUrl) return;

    setIsDownloadingStrip(true);
    const baseTitle =
      (settings?.title || "photobooth").trim().toLowerCase().replace(/\s+/g, "-") || "photobooth";
    const ext = settings?.format || "png";
    const filename = `${baseTitle}-strip-${Date.now().toString().slice(-4)}.${ext}`;
    const userTitle = (settings?.title || "").trim();
    const shareTitle = userTitle ? `${userTitle} Photo Strip` : "Photo Strip";

    await handleShareOrSave(
      targetUrl,
      filename,
      shareTitle,
      () => {
        setTimeout(() => setIsDownloadingStrip(false), 1200);
      },
      "download",
    );
    setIsDownloadingStrip(false);
  };

  const handleDownloadSingle = async (photo: Photo, index: number) => {
    setDownloadingId(photo.id);
    const baseTitle =
      (settings?.title || "photobooth").trim().toLowerCase().replace(/\s+/g, "-") || "photobooth";
    const ext = settings?.format || "png";
    const filename = `${baseTitle}-${Date.now().toString().slice(-4)}-${index + 1}.${ext}`;
    const userTitle = (settings?.title || "").trim();

    await handleShareOrSave(
      photo.dataUrl,
      filename,
      userTitle || undefined,
      () => {
        setDownloadingId(photo.id);
        setTimeout(() => setDownloadingId(null), 1200);
      },
      "download",
    );
  };

  const formatDate = (timestamp: number) => {
    try {
      return new Intl.DateTimeFormat("en", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(timestamp));
    } catch {
      return "";
    }
  };

  return (
    <AppShell>
      <div className="py-6">
        {/* Header section */}
        <section className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="type-h2">Gallery</h1>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                {photos.length} {photos.length === 1 ? "photo" : "photos"}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Preview and download your photo strip, then browse each individual shot below.
            </p>
          </div>

          {photos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCreateBurst}
                disabled={isGeneratingBurst}
                className="btn-secondary flex items-center gap-1.5"
              >
                <Camera size={16} />
                <span>{isGeneratingBurst ? "Generating..." : "Burst Montage"}</span>
              </button>
            </div>
          )}
        </section>

        {/* Empty State */}
        {photos.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="relative mb-5 flex h-20 w-20 items-center justify-center rounded-2xl border border-dashed border-border bg-card/60 shadow-inner">
              <Camera className="h-10 w-10 text-muted-foreground/60" />
            </div>
            <h2 className="type-h3 text-foreground">No photos yet</h2>
            <p className="mt-2 max-w-sm text-sm text-muted-foreground">
              Step into the photobooth to snap vintage-filtered pictures and generate your retro
              print strips.
            </p>
            <Link to="/" className="btn-primary mt-6 inline-flex items-center gap-2">
              <Camera size={16} />
              <span>Open the Booth</span>
            </Link>
          </div>
        ) : (
          <div className="mt-6 space-y-10">
            {/* Full Photo Strip Preview (Main Entry) */}
            <section aria-label="Full photo strip preview" className="flex flex-col items-center">
              <div className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
                <Layers size={16} className="text-primary" />
                <span>{photos.length >= 4 ? "4-Photo Strip" : `${photos.length}-Photo Strip`}</span>
              </div>

              <div className="flex w-full max-w-sm flex-col items-center rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex min-h-[260px] w-full items-center justify-center rounded-lg bg-[#1a1714] p-4">
                  {isGeneratingStrip && !stripPreviewUrl ? (
                    <div className="flex flex-col items-center gap-2 text-xs text-white/75">
                      <div className="h-6 w-6 animate-spin rounded-full border-2 border-white/70 border-t-transparent" />
                      <span>Assembling strip...</span>
                    </div>
                  ) : stripError ? (
                    <div className="flex flex-col items-center gap-2 text-center text-xs text-white/80">
                      <span>Could not assemble the strip preview.</span>
                      <button
                        type="button"
                        onClick={handleRetryStrip}
                        className="rounded bg-white/15 px-3 py-1 text-xs font-medium text-white hover:bg-white/25"
                      >
                        Retry
                      </button>
                    </div>
                  ) : stripPreviewUrl ? (
                    <button
                      type="button"
                      onClick={() => setStripModalUrl(stripPreviewUrl)}
                      className="group cursor-pointer focus:outline-none"
                      aria-label="Open full-size photo strip preview"
                    >
                      <img
                        src={stripPreviewUrl}
                        alt="Assembled photobooth strip"
                        className="max-h-[540px] w-auto max-w-full rounded shadow-xl transition-transform duration-200 group-hover:scale-[1.01]"
                      />
                    </button>
                  ) : null}
                </div>

                {/* Download button directly beneath the strip */}
                <button
                  type="button"
                  onClick={() => handleDownloadStrip()}
                  disabled={isGeneratingStrip || isDownloadingStrip}
                  className="btn-primary mt-4 flex w-full items-center justify-center gap-2"
                >
                  {isDownloadingStrip ? (
                    <Check size={16} />
                  ) : isGeneratingStrip ? (
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    <Download size={16} />
                  )}
                  <span>
                    {isGeneratingStrip
                      ? "Preparing Strip..."
                      : isDownloadingStrip
                        ? "Strip Downloaded"
                        : "Download Strip"}
                  </span>
                </button>
              </div>
            </section>

            {/* Individual Photos in the Strip */}
            <section aria-label="Individual photos in strip">
              <div className="mb-4 flex items-center justify-between border-b border-border/60 pb-2">
                <h2 className="type-h3 text-foreground">Individual Photos</h2>
                <span className="text-xs text-muted-foreground">
                  {orderedPhotos.length} {orderedPhotos.length === 1 ? "photo" : "photos"} in strip
                  order
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-4">
                {orderedPhotos.map((photo, index) => {
                  const slotIndex = typeof photo.slotIndex === "number" ? photo.slotIndex : index;
                  const retakesRemaining = getRetakesRemaining(slotIndex);
                  const isLocked = retakesRemaining === 0;

                  return (
                    <div
                      key={photo.id}
                      className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-card shadow-xs transition hover:shadow-md"
                    >
                      {/* Photo container - iOS long-press compliant */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedPhoto(photo)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            setSelectedPhoto(photo);
                          }
                        }}
                        className="relative aspect-[3/4] w-full cursor-pointer overflow-hidden bg-muted/40"
                        aria-label={`View slot ${slotIndex + 1} photo taken at ${formatDate(photo.timestamp)}`}
                      >
                        <img
                          src={photo.dataUrl}
                          alt={`OpenBooth slot ${slotIndex + 1} snapshot`}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-102"
                          loading="lazy"
                        />
                        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                          #{slotIndex + 1}
                        </span>
                        <span
                          className={`absolute bottom-2 left-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isLocked ? "bg-black/75 text-white/90" : "bg-[#6BA89E]/90 text-white"
                          }`}
                        >
                          {isLocked && <Lock size={10} />}
                          <span>{isLocked ? "Locked" : `${retakesRemaining} retake left`}</span>
                        </span>
                        {/* Subtle hover overlay for desktop */}
                        <div className="pointer-events-none absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/10" />
                      </div>

                      {/* Footer metadata & download action */}
                      <div className="flex items-center justify-between border-t border-border/60 bg-card px-2.5 py-2">
                        <div className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
                          <Calendar size={12} className="shrink-0" />
                          <span className="truncate">{formatDate(photo.timestamp)}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDownloadSingle(photo, slotIndex)}
                          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:scale-95"
                          title="Download photo"
                          aria-label={`Download slot ${slotIndex + 1} photo`}
                        >
                          {downloadingId === photo.id ? (
                            <Check size={14} className="text-primary" />
                          ) : (
                            <Download size={14} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {/* Full-Screen Preview Modal for Single Photo */}
        {selectedPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={() => setSelectedPhoto(null)}
          >
            <div
              className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal header */}
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <span className="type-caption font-medium text-foreground">
                  Photo Preview • {formatDate(selectedPhoto.timestamp)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedPhoto(null)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Image body with iOS long-press callout */}
              <div className="relative flex flex-1 items-center justify-center overflow-auto bg-black/30 p-2 sm:p-4">
                <img
                  src={selectedPhoto.dataUrl}
                  alt="Full-size snapshot preview"
                  className="max-h-[60vh] w-auto max-w-full rounded-md object-contain shadow-lg"
                />
              </div>

              {/* Mobile hint */}
              <div className="flex items-center gap-1.5 border-t border-border/50 bg-secondary/5 px-4 py-2 text-xs text-muted-foreground">
                <Info size={14} className="shrink-0 text-primary" />
                <span>
                  Tip: On iPhone hold image to “Save to Photos”. On Android, tap Download to save
                  directly to your device storage / Pictures folder.
                </span>
              </div>

              {/* Modal actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card p-4">
                <button
                  type="button"
                  onClick={() => setSelectedPhoto(null)}
                  className="btn-secondary"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ext = settings?.format || "png";
                    const userTitle = (settings?.title || "").trim();
                    handleShareOrSave(
                      selectedPhoto.dataUrl,
                      `openbooth-${selectedPhoto.id.slice(0, 6)}.${ext}`,
                      userTitle || undefined,
                      undefined,
                      "download",
                    );
                  }}
                  className="btn-primary flex items-center gap-1.5"
                >
                  <Download size={16} />
                  <span>Download Photo</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Strip Preview Modal */}
        {stripModalUrl && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs animate-in fade-in duration-200"
            onClick={() => setStripModalUrl(null)}
          >
            <div
              className="relative flex max-h-[95vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <span className="type-caption font-medium text-foreground">Photobooth Strip</span>
                <button
                  type="button"
                  onClick={() => setStripModalUrl(null)}
                  className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="Close strip modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Strip Image */}
              <div className="relative flex flex-1 items-center justify-center overflow-auto bg-[#1a1714] p-4">
                <img
                  src={stripModalUrl}
                  alt="Rendered photobooth strip"
                  className="max-h-[62vh] w-auto max-w-full rounded shadow-2xl"
                />
              </div>

              {/* Mobile hint */}
              <div className="flex items-center gap-1.5 border-t border-border/50 bg-secondary/5 px-4 py-2 text-xs text-muted-foreground">
                <Info size={14} className="shrink-0 text-primary" />
                <span>
                  Tip: On iPhone hold image to “Save to Photos”. On Android, tap Download to save
                  directly to your device storage / Pictures folder.
                </span>
              </div>

              {/* Footer actions */}
              <div className="flex items-center justify-end gap-2 border-t border-border bg-card p-4">
                <button
                  type="button"
                  onClick={() => setStripModalUrl(null)}
                  className="btn-secondary"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadStrip(stripModalUrl)}
                  className="btn-primary flex items-center gap-1.5"
                >
                  <Download size={16} />
                  <span>Download Strip</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
