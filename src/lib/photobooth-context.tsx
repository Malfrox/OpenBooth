import {
  createContext,
  useContext,
  useState,
  useCallback,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

export const MAX_STRIP_PHOTOS = 4;
export const MAX_RETAKES_PER_SLOT = 1;

export type Photo = {
  id: string;
  dataUrl: string;
  filterCss: string;
  timestamp: number;
  slotIndex?: number;
  retakesUsed?: number;
};

export type BoothSettings = {
  timer: number; // 0 | 3 | 5 | 10
  facingMode: "user" | "environment";
  format: "png" | "jpeg";
  resolution: { w: number; h: number };
  title: string;
};

type Ctx = {
  photos: Photo[];
  slotRetakes: number[];
  activeRetakeSlot: number | null;
  isStripFull: boolean;
  nextOpenSlot: number | null;
  addPhoto: (p: Photo) => boolean;
  retakePhoto: (slotIndex: number, p: Photo) => boolean;
  startRetake: (slotIndex: number) => boolean;
  cancelRetake: () => void;
  getRetakesRemaining: (slotIndex: number) => number;
  isSlotLocked: (slotIndex: number) => boolean;
  removePhoto: (id: string) => boolean;
  clearPhotos: () => void;
  selectedFilter: string;
  setSelectedFilter: (css: string) => void;
  selectedFilterName: string;
  setSelectedFilterName: (name: string) => void;
  settings: BoothSettings;
  updateSettings: (patch: Partial<BoothSettings>) => void;
};

const BoothContext = createContext<Ctx | null>(null);

const defaultSettings: BoothSettings = {
  timer: 3,
  facingMode: "user",
  format: "png",
  resolution: { w: 1080, h: 1440 },
  title: "",
};

const INITIAL_SLOT_RETAKES = (): number[] => Array.from({ length: MAX_STRIP_PHOTOS }, () => 0);

export function findNextOpenSlot(photos: Photo[]): number | null {
  if (photos.length >= MAX_STRIP_PHOTOS) return null;
  const occupied = new Set(
    photos.map((p, idx) => (typeof p.slotIndex === "number" ? p.slotIndex : idx)),
  );
  for (let i = 0; i < MAX_STRIP_PHOTOS; i++) {
    if (!occupied.has(i)) return i;
  }
  return null;
}

export function sortPhotosNewestSlotFirst(photos: Photo[]): Photo[] {
  return [...photos].sort((a, b) => (b.slotIndex ?? 0) - (a.slotIndex ?? 0));
}

export const BoothProvider = ({ children }: { children: ReactNode }) => {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [slotRetakes, setSlotRetakes] = useState<number[]>(INITIAL_SLOT_RETAKES);
  const [activeRetakeSlot, setActiveRetakeSlot] = useState<number | null>(null);
  const [selectedFilter, setSelectedFilter] = useState("none");
  const [selectedFilterName, setSelectedFilterName] = useState("Normal");
  const [settings, setSettings] = useState<BoothSettings>(defaultSettings);

  // Refs keep synchronous guards accurate even if two callbacks fire in the same tick
  const photosRef = useRef<Photo[]>(photos);
  photosRef.current = photos;
  const slotRetakesRef = useRef<number[]>(slotRetakes);
  slotRetakesRef.current = slotRetakes;

  const getRetakesRemaining = useCallback(
    (slotIndex: number) => {
      if (slotIndex < 0 || slotIndex >= MAX_STRIP_PHOTOS) return 0;
      const used = slotRetakes[slotIndex] ?? 0;
      return Math.max(0, MAX_RETAKES_PER_SLOT - used);
    },
    [slotRetakes],
  );

  const isSlotLocked = useCallback(
    (slotIndex: number) => getRetakesRemaining(slotIndex) === 0,
    [getRetakesRemaining],
  );

  const addPhoto = useCallback((p: Photo): boolean => {
    const currentPhotos = photosRef.current;
    const openSlot = findNextOpenSlot(currentPhotos);
    if (openSlot === null) return false;

    const currentRetakes = slotRetakesRef.current[openSlot] ?? 0;
    const nextPhoto: Photo = {
      ...p,
      slotIndex: openSlot,
      retakesUsed: currentRetakes,
    };

    const nextPhotos = sortPhotosNewestSlotFirst([nextPhoto, ...currentPhotos]);
    photosRef.current = nextPhotos;
    setPhotos(nextPhotos);
    return true;
  }, []);

  const retakePhoto = useCallback((slotIndex: number, p: Photo): boolean => {
    if (slotIndex < 0 || slotIndex >= MAX_STRIP_PHOTOS) return false;

    const currentPhotos = photosRef.current;
    const targetIdx = currentPhotos.findIndex((photo) => photo.slotIndex === slotIndex);
    if (targetIdx === -1) return false;

    const currentRetakes = slotRetakesRef.current[slotIndex] ?? 0;
    if (currentRetakes >= MAX_RETAKES_PER_SLOT) return false;

    const nextRetakesUsed = currentRetakes + 1;
    const updatedPhoto: Photo = {
      ...p,
      slotIndex,
      retakesUsed: nextRetakesUsed,
    };

    const nextRetakes = [...slotRetakesRef.current];
    nextRetakes[slotIndex] = nextRetakesUsed;
    slotRetakesRef.current = nextRetakes;
    setSlotRetakes(nextRetakes);

    const nextPhotos = [...currentPhotos];
    nextPhotos[targetIdx] = updatedPhoto;
    const sorted = sortPhotosNewestSlotFirst(nextPhotos);
    photosRef.current = sorted;
    setPhotos(sorted);
    setActiveRetakeSlot(null);
    return true;
  }, []);

  const startRetake = useCallback((slotIndex: number): boolean => {
    if (slotIndex < 0 || slotIndex >= MAX_STRIP_PHOTOS) return false;
    const exists = photosRef.current.some((p) => p.slotIndex === slotIndex);
    if (!exists) return false;
    const used = slotRetakesRef.current[slotIndex] ?? 0;
    if (used >= MAX_RETAKES_PER_SLOT) return false;
    setActiveRetakeSlot(slotIndex);
    return true;
  }, []);

  const cancelRetake = useCallback(() => {
    setActiveRetakeSlot(null);
  }, []);

  const removePhoto = useCallback(
    (id: string): boolean => {
      const currentPhotos = photosRef.current;
      const target = currentPhotos.find((p) => p.id === id);
      if (!target) return false;

      const slot = target.slotIndex;
      if (typeof slot === "number" && slot >= 0 && slot < MAX_STRIP_PHOTOS) {
        const used = slotRetakesRef.current[slot] ?? 0;
        // Locked slots cannot be deleted to bypass the retake limit
        if (used >= MAX_RETAKES_PER_SLOT) return false;

        // Removing an unlocked photo consumes its single retake so re-shooting locks the slot
        const nextRetakes = [...slotRetakesRef.current];
        nextRetakes[slot] = MAX_RETAKES_PER_SLOT;
        slotRetakesRef.current = nextRetakes;
        setSlotRetakes(nextRetakes);

        if (activeRetakeSlot === slot) {
          setActiveRetakeSlot(null);
        }
      }

      const nextPhotos = currentPhotos.filter((p) => p.id !== id);
      photosRef.current = nextPhotos;
      setPhotos(nextPhotos);
      return true;
    },
    [activeRetakeSlot],
  );

  const clearPhotos = useCallback(() => {
    const freshRetakes = INITIAL_SLOT_RETAKES();
    photosRef.current = [];
    slotRetakesRef.current = freshRetakes;
    setPhotos([]);
    setSlotRetakes(freshRetakes);
    setActiveRetakeSlot(null);
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<BoothSettings>) => setSettings((prev) => ({ ...prev, ...patch })),
    [],
  );

  const nextOpenSlot = useMemo(() => findNextOpenSlot(photos), [photos]);
  const isStripFull = photos.length >= MAX_STRIP_PHOTOS;

  return (
    <BoothContext.Provider
      value={{
        photos,
        slotRetakes,
        activeRetakeSlot,
        isStripFull,
        nextOpenSlot,
        addPhoto,
        retakePhoto,
        startRetake,
        cancelRetake,
        getRetakesRemaining,
        isSlotLocked,
        removePhoto,
        clearPhotos,
        selectedFilter,
        setSelectedFilter,
        selectedFilterName,
        setSelectedFilterName,
        settings,
        updateSettings,
      }}
    >
      {children}
    </BoothContext.Provider>
  );
};

export function useBooth() {
  const ctx = useContext(BoothContext);
  if (!ctx) throw new Error("useBooth must be used within BoothProvider");
  return ctx;
}
