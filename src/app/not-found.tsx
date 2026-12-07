import Link from "next/link";

/** 404 for unknown pages and missing Events or Photos. */
export default function NotFound() {
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center text-center px-6 bg-white">
      <p className="text-5xl">💐</p>
      <h1 className="mt-4 text-xl font-bold text-gray-900">Página não encontrada</h1>
      <p className="mt-2 text-sm text-gray-500 max-w-xs">
        O link pode estar incompleto. Tente escanear de novo o QR Code da sua mesa.
      </p>
      <Link
        href="/e/caio-e-sarah"
        className="mt-6 px-5 py-3 rounded-2xl bg-marsala-ink hover:bg-marsala-ink-hover text-white text-sm font-semibold"
      >
        Ir para as fotos da festa
      </Link>
    </main>
  );
}
