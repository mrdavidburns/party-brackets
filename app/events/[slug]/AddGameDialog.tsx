"use client";

import { useRef } from "react";

import { addGame } from "@/app/actions/games";
import { BracketType, GameFormat } from "@/app/generated/prisma/enums";

export default function AddGameDialog({ eventId }: { eventId: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  function open() {
    dialogRef.current?.showModal();
  }
  function close() {
    dialogRef.current?.close();
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition"
      >
        + Add game
      </button>

      <dialog
        ref={dialogRef}
        onClick={(e) => {
          // Click on backdrop closes (target is the dialog itself, not a child).
          if (e.target === dialogRef.current) close();
        }}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/60 backdrop:backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <form
          action={async (formData) => {
            await addGame(formData);
            close();
          }}
          className="space-y-4 p-6"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Add a game
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="rounded p-1 text-slate-400 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-400 dark:text-slate-500 dark:hover:text-slate-200"
            >
              ✕
            </button>
          </div>

          <input type="hidden" name="eventId" value={eventId} />

          <div className="space-y-1.5">
            <label
              htmlFor="dialog-game-name"
              className="block text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              Name
            </label>
            <input
              id="dialog-game-name"
              name="name"
              required
              maxLength={120}
              autoFocus
              placeholder="Darts, Cornhole, Jenga..."
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="dialog-game-format"
                className="block text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Format
              </label>
              <select
                id="dialog-game-format"
                name="format"
                defaultValue={GameFormat.SOLO}
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={GameFormat.SOLO}>Solo</option>
                <option value={GameFormat.PAIR}>Pair</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="dialog-game-bracket-type"
                className="block text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Bracket
              </label>
              <select
                id="dialog-game-bracket-type"
                name="bracketType"
                defaultValue={BracketType.SINGLE}
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value={BracketType.SINGLE}>Single elim</option>
                <option value={BracketType.DOUBLE}>Double elim</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dialog-game-play-areas"
              className="block text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              Play areas
            </label>
            <input
              id="dialog-game-play-areas"
              name="playAreas"
              type="number"
              min={1}
              max={8}
              defaultValue={1}
              className="w-24 rounded-lg border border-slate-300 bg-white px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Number of tables/stations where matches can run in parallel.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={close}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition"
            >
              Add game
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
