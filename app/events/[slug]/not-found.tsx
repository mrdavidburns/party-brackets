import Link from "next/link";

export default function EventNotFound() {
  return (
    <main className="mx-auto w-full max-w-2xl p-6 space-y-4">
      <h1 className="text-3xl font-bold">Event not found</h1>
      <p className="text-gray-600">
        We couldn&apos;t find the event you were looking for.
      </p>
      <Link
        href="/"
        className="inline-block text-blue-700 underline focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
      >
        ← Back to all events
      </Link>
    </main>
  );
}
