/**
 * Заповнення ДЕМО-середовища тестовими даними.
 *   npm run seed:demo
 * Потрібні: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DEMO_PASSWORD,
 * NEXT_PUBLIC_DEMO_MODE=true. У робочому середовищі скрипт відмовляється працювати.
 */
import { config } from "dotenv";
import { seedDemo } from "../src/lib/demo/seed";

config({ path: process.env.ENV_FILE ?? ".env.local" });

async function main() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") {
    console.error("Refusing to seed: NEXT_PUBLIC_DEMO_MODE is not 'true'. Demo data is only for the demo environment.");
    process.exit(1);
  }
  const res = await seedDemo({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL!,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
    password: process.env.DEMO_PASSWORD ?? "",
    log: (s) => console.log("•", s),
  });
  console.log(res.created ? "Done:" : "Already seeded:", res.organizationId);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
