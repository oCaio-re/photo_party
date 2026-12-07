"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

/** Shown when a page crashes while rendering; the Guest can try again without reloading. */
export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="min-h-dvh flex flex-col items-center justify-center text-center px-6 bg-white">
      <p className="text-5xl">🥂</p>
      <h1 className="mt-4 text-xl font-bold text-gray-900">Algo deu errado por aqui</h1>
      <p className="mt-2 text-sm text-gray-500 max-w-xs">
        Foi um tropeço nosso, não seu. Tente de novo; se continuar, recarregue a página.
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-6 px-5 py-3 rounded-2xl bg-marsala-ink hover:bg-marsala-ink-hover text-white text-sm font-semibold cursor-pointer"
      >
        Tentar de novo
      </button>
    </main>
  );
}
