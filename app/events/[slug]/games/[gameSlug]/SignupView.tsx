import { addEntrant, removeEntrant } from "@/app/actions/entrants";
import { generateBracket } from "@/app/actions/brackets";
import { GameFormat } from "@/app/generated/prisma/enums";

interface SignupViewProps {
  game: {
    id: string;
    format: GameFormat;
    entrants: Array<{
      id: string;
      displayName: string;
      members: Array<{ id: string; name: string }>;
    }>;
  };
  knownNames: string[];
  knownPairs: Array<{ member1: string; member2: string }>;
}

export default function SignupView({
  game,
  knownNames,
  knownPairs,
}: SignupViewProps) {
  const isPair = game.format === GameFormat.PAIR;
  const canGenerate = game.entrants.length >= 2;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold dark:text-slate-100">Sign up</h2>
        <form action={addEntrant} className="flex flex-wrap gap-2">
          <input type="hidden" name="gameId" value={game.id} />
          <label htmlFor="member1" className="sr-only">
            {isPair ? "First player" : "Name"}
          </label>
          <input
            id="member1"
            name="member1"
            required
            maxLength={120}
            placeholder={isPair ? "First player" : "Name"}
            list={knownNames.length > 0 ? "known-names" : undefined}
            autoComplete="off"
            className="flex-1 min-w-[8rem] rounded-lg border border-slate-300 bg-white px-4 py-2.5 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {isPair && (
            <>
              <label htmlFor="member2" className="sr-only">
                Second player
              </label>
              <input
                id="member2"
                name="member2"
                required
                maxLength={120}
                placeholder="Second player"
                list={knownNames.length > 0 ? "known-names" : undefined}
                autoComplete="off"
                className="flex-1 min-w-[8rem] rounded-lg border border-slate-300 bg-white px-4 py-2.5 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </>
          )}
          <button
            type="submit"
            className="rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 px-5 py-2.5 font-medium text-white shadow-sm hover:from-indigo-500 hover:to-violet-500 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition"
          >
            Add
          </button>
        </form>
        {knownNames.length > 0 && (
          <datalist id="known-names">
            {knownNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        )}
        {!isPair && knownNames.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick add
            </p>
            <div className="flex flex-wrap gap-2">
              {knownNames.map((n) => (
                <form key={n} action={addEntrant} className="inline-block">
                  <input type="hidden" name="gameId" value={game.id} />
                  <input type="hidden" name="member1" value={n} />
                  <button
                    type="submit"
                    className="rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 shadow-sm hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300"
                  >
                    + {n}
                  </button>
                </form>
              ))}
            </div>
          </div>
        )}
        {isPair && knownPairs.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Quick add pairs
            </p>
            <div className="flex flex-wrap gap-2">
              {knownPairs.map((p) => {
                const key = `${p.member1}|${p.member2}`;
                return (
                  <form
                    key={key}
                    action={addEntrant}
                    className="inline-block"
                  >
                    <input type="hidden" name="gameId" value={game.id} />
                    <input type="hidden" name="member1" value={p.member1} />
                    <input type="hidden" name="member2" value={p.member2} />
                    <button
                      type="submit"
                      className="rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700 shadow-sm hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/40 dark:hover:text-indigo-300"
                    >
                      + {p.member1} & {p.member2}
                    </button>
                  </form>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm p-6 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold dark:text-slate-100">Entrants</h2>
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {game.entrants.length} signed up
          </span>
        </div>
        {game.entrants.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No entrants yet — sign someone up above.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {game.entrants.map((entrant, idx) => (
              <li
                key={entrant.id}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {idx + 1}
                  </span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {entrant.displayName}
                  </span>
                </div>
                <form action={removeEntrant}>
                  <input type="hidden" name="entrantId" value={entrant.id} />
                  <button
                    type="submit"
                    className="text-sm text-slate-400 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500 rounded dark:text-slate-500 dark:hover:text-red-400"
                  >
                    Remove
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <form action={generateBracket}>
          <input type="hidden" name="gameId" value={game.id} />
          <button
            type="submit"
            disabled={!canGenerate}
            className="w-full rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 px-5 py-3 text-base font-semibold text-white shadow-md hover:from-indigo-500 hover:to-violet-500 disabled:bg-gradient-to-br disabled:from-slate-300 disabled:to-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed disabled:shadow-none focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition dark:disabled:from-slate-700 dark:disabled:to-slate-700 dark:disabled:text-slate-500"
          >
            Generate bracket
          </button>
          {!canGenerate && (
            <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
              At least 2 entrants are required.
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
