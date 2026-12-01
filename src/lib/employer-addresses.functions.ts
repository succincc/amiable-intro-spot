import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AnswerInput, EmployerAddresses } from "@/lib/employeraddresses.server";

// ============================================================================
// employer-addresses.functions.ts: the signed-in person's previous
// employers' street addresses (employeraddresses.server.ts), for the review.
//
//   getEmployerAddresses()        { available, items, waiting }: each employer
//                                 of their history the engine looked up, the
//                                 ones waiting for them first, with the
//                                 published locations offered
//   answerEmployerAddress({...})  one answer: { id, choose: <option id> },
//                                 { id, own: { street, street2?, city, state,
//                                 zip } } or { id, decline: true }
//
// Own rows only (row-level security). Nothing here guesses: a confirmed
// address is the person's choice or their own typing.
// ============================================================================

export const getEmployerAddresses = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EmployerAddresses> => {
    const { readEmployerAddresses } = await import("@/lib/employeraddresses.server");
    return readEmployerAddresses(context.supabase);
  });

export const answerEmployerAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: AnswerInput): AnswerInput => {
    const id = String((d as { id?: unknown })?.id ?? "").slice(0, 40);
    if (d && "decline" in d && d.decline === true) return { id, decline: true };
    if (d && "choose" in d) return { id, choose: String(d.choose ?? "").slice(0, 10) };
    if (d && "own" in d && d.own && typeof d.own === "object") {
      const o = d.own;
      return {
        id,
        own: {
          street: String(o.street ?? ""),
          street2: o.street2 == null ? null : String(o.street2),
          city: String(o.city ?? ""),
          state: String(o.state ?? ""),
          zip: String(o.zip ?? ""),
        },
      };
    }
    return { id, decline: false } as unknown as AnswerInput;
  })
  .handler(async ({ context, data }): Promise<{ ok: boolean; error?: string }> => {
    const { answerEmployerAddress: answer } = await import("@/lib/employeraddresses.server");
    return answer(context.supabase, data);
  });
