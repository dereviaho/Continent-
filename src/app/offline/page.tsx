export const dynamic = "force-static";

export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas p-6 text-center">
      <div className="text-sm font-bold tracking-[0.2em]">CONTINENT CONTROL</div>
      <p className="text-muted">Немає зʼєднання з інтернетом. Перевірте мережу та спробуйте ще раз.</p>
      <p className="text-xs text-muted">No internet connection · Нет соединения с интернетом</p>
    </div>
  );
}
