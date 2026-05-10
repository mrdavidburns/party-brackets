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
}

/**
 * Signup state of the bracket page.
 *
 * Renders the signup form (1 input for SOLO, 2 for PAIR), the current entrant
 * roster with per-row remove buttons, and a "Generate bracket" button that is
 * disabled when fewer than 2 entrants are registered.
 */
export default function SignupView({ game }: SignupViewProps) {
  const isPair = game.format === GameFormat.PAIR;
  const canGenerate = game.entrants.length >= 2;

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Sign up</h2>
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
            className="flex-1 min-w-[8rem] rounded border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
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
                className="flex-1 min-w-[8rem] rounded border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </>
          )}
          <button
            type="submit"
            className="rounded bg-black px-4 py-2 text-white hover:bg-gray-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            Add
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">
          Entrants ({game.entrants.length})
        </h2>
        {game.entrants.length === 0 ? (
          <p className="text-gray-500">
            No entrants yet — sign someone up above.
          </p>
        ) : (
          <ul className="space-y-2">
            {game.entrants.map((entrant) => (
              <li
                key={entrant.id}
                className="flex items-center justify-between rounded border border-gray-200 bg-white p-3"
              >
                <span className="font-medium">{entrant.displayName}</span>
                <form action={removeEntrant}>
                  <input
                    type="hidden"
                    name="entrantId"
                    value={entrant.id}
                  />
                  <button
                    type="submit"
                    className="text-sm text-red-600 underline hover:text-red-800 focus:outline-none focus:ring-2 focus:ring-red-500 rounded"
                  >
                    Remove
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <form action={generateBracket}>
          <input type="hidden" name="gameId" value={game.id} />
          <button
            type="submit"
            disabled={!canGenerate}
            className="rounded bg-blue-700 px-4 py-2 text-white hover:bg-blue-800 disabled:bg-gray-300 disabled:text-gray-500 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
          >
            Generate bracket
          </button>
          {!canGenerate && (
            <p className="mt-2 text-sm text-gray-500">
              At least 2 entrants are required.
            </p>
          )}
        </form>
      </section>
    </div>
  );
}
