/** Enquanto a página da loja carrega: esqueleto com brilho no lugar de tela vazia. */
export default function LojaLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6" aria-busy="true" aria-label="Carregando">
      <div className="esqueleto h-40 rounded-2xl sm:h-64" />
      <div className="mt-8 flex justify-center gap-4 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex w-20 shrink-0 flex-col items-center gap-2 sm:w-24">
            <div className="esqueleto size-20 rounded-full sm:size-24" />
            <div className="esqueleto h-3 w-14 rounded" />
          </div>
        ))}
      </div>
      <div className="esqueleto mt-10 h-6 w-40 rounded" />
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="rounded-xl bg-white p-3 ring-1 ring-gray-200">
            <div className="esqueleto aspect-square rounded-lg" />
            <div className="esqueleto mt-3 h-3 w-full rounded" />
            <div className="esqueleto mt-2 h-3 w-2/3 rounded" />
            <div className="esqueleto mt-4 h-5 w-1/2 rounded" />
          </div>
        ))}
      </div>
    </div>
  )
}
