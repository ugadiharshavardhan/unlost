import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getPublicItems } from "@/services/public-items.service";
import { ITEM_CATEGORIES, type ItemCategory } from "@/types/reports";

export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? undefined;
  const typeParam = searchParams.get("type");
  const catParam = searchParams.get("category");
  const location = searchParams.get("location") ?? undefined;

  const reportType =
    typeParam === "LOST" || typeParam === "FOUND" ? typeParam : "ALL";
  const normalizedCat = catParam?.trim().toLowerCase() ?? "";
  const category =
    normalizedCat && ITEM_CATEGORIES.includes(normalizedCat as ItemCategory)
      ? (normalizedCat as ItemCategory)
      : "all";

  const result = await getPublicItems(
    {
      q,
      reportType,
      category,
      location,
      limit: 40,
    },
    user?.id
  );

  return NextResponse.json(result);
}
