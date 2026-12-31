export default function TodayMarker({ x }: { x: number }) {
  if (x < 0) return null;
  return (
    <div className="absolute top-0 bottom-0 z-10 pointer-events-none" style={{ left: x }}>
      <div className="w-px h-full bg-sky-400/60" />
      <div className="absolute -top-4 -translate-x-1/2 text-[9px] font-semibold uppercase tracking-wider text-sky-400 whitespace-nowrap">
        Today
      </div>
    </div>
  );
}
