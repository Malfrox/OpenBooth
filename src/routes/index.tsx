import { createFileRoute } from "@tanstack/react-router";
import { Camera, ImageOff, Lock, RotateCcw, X } from "lucide-react";
import { useEffect, useState, useCallback } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { FilterStrip } from "@/components/FilterStrip";
import { ViewfinderHUD } from "@/components/ViewfinderHUD";
import { PolaroidTray } from "@/components/PolaroidTray";
import { MAX_STRIP_PHOTOS, useBooth } from "@/lib/photobooth-context";
import { useCamera } from "@/hooks/use-camera";
import { useCapture } from "@/hooks/use-capture";
import { useBoothAudio } from "@/lib/booth-audio";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Open Booth — Retro Camera Booth" },
      {
        name: "description",
        content:
          "A warm, retro photobooth: live preview, vintage film filters, and printable layouts.",
      },
      { property: "og:title", content: "Open Booth — Retro Camera Booth" },
      {
        property: "og:description",
        content:
          "A warm, retro photobooth: live preview, vintage film filters, and printable layouts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Booth,
});

function Booth() {
  const {
    photos,
    selectedFilter,
    selectedFilterName,
    settings,
    isStripFull,
    activeRetakeSlot,
    addPhoto,
    retakePhoto,
    cancelRetake,
    isSlotLocked,
  } = useBooth();
  const { videoRef, state: camState, start: startCamera } = useCamera(settings.facingMode);
  const { capture, countdown, startTimer, cancelTimer } = useCapture();
  const { playCountdownBeep, playShutterClick } = useBoothAudio();
  const [flash, setFlash] = useState(false);

  const isRetaking = activeRetakeSlot !== null;
  const allSlotsLocked =
    isStripFull &&
    photos.every((p, idx) => isSlotLocked(typeof p.slotIndex === "number" ? p.slotIndex : idx));
  const captureDisabled =
    camState !== "active" || countdown !== null || (isStripFull && !isRetaking);

  // Auto-start camera on mount or whenever facingMode changes
  useEffect(() => {
    // ponytail: typeof window guard is enough for SSR safety
    if (typeof window !== "undefined") {
      startCamera(settings.facingMode);
    }
  }, [settings.facingMode, startCamera]);

  const handleCapture = useCallback(() => {
    if (!videoRef.current || camState !== "active") return;

    if (activeRetakeSlot !== null) {
      if (isSlotLocked(activeRetakeSlot)) {
        toast.error(`Slot ${activeRetakeSlot + 1} is locked after its retake.`);
        cancelRetake();
        return;
      }
    } else if (isStripFull) {
      toast.error(`Maximum of ${MAX_STRIP_PHOTOS} photos reached for this strip.`);
      return;
    }

    const targetRetakeSlot = activeRetakeSlot;

    startTimer(
      settings.timer,
      () => {
        if (!videoRef.current) return;
        const dataUrl = capture(
          videoRef.current,
          selectedFilter,
          settings.format,
          settings.facingMode === "user",
        );
        if (!dataUrl) return;

        const newPhoto = {
          id: crypto.randomUUID(),
          dataUrl,
          filterCss: selectedFilter,
          timestamp: Date.now(),
        };

        if (targetRetakeSlot !== null) {
          const replaced = retakePhoto(targetRetakeSlot, newPhoto);
          if (!replaced) {
            toast.error(`Slot ${targetRetakeSlot + 1} is already locked.`);
            return;
          }
          playShutterClick();
          setFlash(true);
          setTimeout(() => setFlash(false), 200);
          toast.success(`Slot ${targetRetakeSlot + 1} retaken and locked.`);
          return;
        }

        const added = addPhoto(newPhoto);
        if (!added) {
          toast.error(`Maximum of ${MAX_STRIP_PHOTOS} photos reached for this strip.`);
          return;
        }

        // Mechanical shutter sound & flash effect
        playShutterClick();
        setFlash(true);
        setTimeout(() => setFlash(false), 200);
        toast.success("Photo captured! (1 retake available)");
      },
      () => {
        // Countdown beep tick
        playCountdownBeep();
      },
    );
  }, [
    camState,
    settings,
    selectedFilter,
    activeRetakeSlot,
    isStripFull,
    isSlotLocked,
    cancelRetake,
    addPhoto,
    retakePhoto,
    capture,
    startTimer,
    videoRef,
    playCountdownBeep,
    playShutterClick,
  ]);

  const handleCancelRetake = useCallback(() => {
    cancelTimer();
    cancelRetake();
  }, [cancelTimer, cancelRetake]);

  const statusText = isRetaking
    ? `Retaking Slot ${activeRetakeSlot + 1} — this slot will lock after capture`
    : allSlotsLocked
      ? `Strip complete (${MAX_STRIP_PHOTOS}/${MAX_STRIP_PHOTOS}) — all slots locked`
      : isStripFull
        ? `Strip complete (${MAX_STRIP_PHOTOS}/${MAX_STRIP_PHOTOS}) — select an unlocked slot to retake`
        : `${photos.length}/${MAX_STRIP_PHOTOS} photos captured`;

  return (
    <AppShell>
      <section className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 py-4">
        <div className="min-w-0">
          <h1 className="type-h1 truncate text-[26px] sm:text-[32px]">Open Booth</h1>
          <p className="mt-1 text-sm text-muted-foreground">{statusText}</p>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground">
          {allSlotsLocked && <Lock size={12} className="text-muted-foreground" />}
          <span>
            {photos.length}/{MAX_STRIP_PHOTOS}
          </span>
        </div>
      </section>

      <div className="grid gap-4 pb-8 md:grid-cols-2 md:gap-8">
        {/* Camera Preview */}
        <div className="relative overflow-hidden rounded-lg border border-border bg-card">
          <div className="relative aspect-[3/4] max-h-[min(64vh,560px)] w-full sm:aspect-[9/16] md:aspect-[3/4] md:max-h-none">
            <>
              {/* Live video with selected filter applied via CSS */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="absolute inset-0 h-full w-full object-cover"
                style={{
                  filter: selectedFilter,
                  transform: settings.facingMode === "user" ? "scaleX(-1)" : "none",
                }}
              />
              {/* Grid overlay */}
              <div
                className="pointer-events-none absolute inset-0 opacity-40"
                style={{
                  backgroundImage:
                    "linear-gradient(to right, rgba(249,247,243,.5) 1px, transparent 1px), linear-gradient(to bottom, rgba(249,247,243,.5) 1px, transparent 1px)",
                  backgroundSize: "33.33% 33.33%",
                }}
              />
              {/* Vignette */}
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(circle at 50% 45%, rgba(0,0,0,0) 45%, rgba(61,56,48,0.35) 100%)",
                }}
              />
            </>

            {camState === "denied" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-card p-8 text-center">
                <ImageOff size={48} className="text-destructive" />
                <h2 className="type-h2">Camera access needed</h2>
                <p className="text-sm text-muted-foreground">
                  Allow camera access in your browser to use photobooth
                </p>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => startCamera(settings.facingMode)}
                >
                  Try again
                </button>
              </div>
            )}

            {(camState === "idle" || camState === "requesting") && (
              <div className="absolute inset-0 flex items-center justify-center bg-card">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-muted-foreground border-t-transparent" />
              </div>
            )}

            {/* Flash overlay */}
            {flash && (
              <div className="pointer-events-none absolute inset-0 animate-fade-out bg-white" />
            )}

            {/* Countdown */}
            {countdown !== null && (
              <span className="type-timer absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-background drop-shadow-lg">
                {countdown}
              </span>
            )}

            {/* Filter name badge */}
            {camState === "active" && (
              <span className="absolute left-3 top-3 z-20 rounded bg-black/40 px-2 py-1 text-xs text-white backdrop-blur-sm">
                {selectedFilterName}
              </span>
            )}

            {/* Viewfinder Controls HUD */}
            <ViewfinderHUD />

            {/* Retake / Limit Banner */}
            {camState === "active" && isRetaking && (
              <div className="absolute inset-x-3 bottom-24 z-20 flex items-center justify-between gap-2 rounded-full border border-white/25 bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <RotateCcw size={13} className="text-[#D4A574]" />
                  <span>Retaking Slot {activeRetakeSlot + 1} (final shot)</span>
                </span>
                <button
                  type="button"
                  onClick={handleCancelRetake}
                  className="inline-flex items-center gap-0.5 rounded-full bg-white/15 px-2 py-0.5 text-[11px] hover:bg-white/25"
                >
                  <X size={11} />
                  <span>Cancel</span>
                </button>
              </div>
            )}

            {camState === "active" && isStripFull && !isRetaking && (
              <div className="absolute inset-x-3 bottom-24 z-20 flex justify-center sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/20 bg-black/65 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md">
                  <Lock size={12} className="text-[#D4A574]" />
                  <span>
                    {allSlotsLocked
                      ? "4/4 complete — all slots locked"
                      : "4/4 complete — pick a slot to retake"}
                  </span>
                </span>
              </div>
            )}

            {/* Capture button */}
            <button
              type="button"
              aria-label={
                isRetaking
                  ? `Capture retake for slot ${activeRetakeSlot + 1}`
                  : isStripFull
                    ? "Maximum of 4 photos reached"
                    : "Capture photo"
              }
              onClick={handleCapture}
              disabled={captureDisabled}
              className="absolute bottom-6 left-1/2 flex size-16 -translate-x-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-capture)] transition-transform duration-200 ease-[var(--ease-spring)] hover:scale-105 hover:bg-primary-hover hover:shadow-[var(--shadow-capture-hover)] active:scale-95 active:shadow-[var(--shadow-capture-active)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRetaking ? (
                <RotateCcw size={26} />
              ) : isStripFull ? (
                <Lock size={24} />
              ) : (
                <Camera size={28} />
              )}
            </button>
          </div>
        </div>

        {/* Sidebar: Filters */}
        <div className="min-w-0 space-y-4 md:space-y-6">
          <div className="overflow-hidden rounded-lg border border-border">
            <FilterStrip />
          </div>

          {/* Polaroid Captured Tray */}
          <PolaroidTray />
        </div>
      </div>
    </AppShell>
  );
}
