import { NextResponse } from "next/server";
import { addService } from "@/lib/paas-cli";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const body = await request.json();
  const { serviceType, mode, options } = body as {
    serviceType: string;
    mode: string;
    options?: string[];
  };

  if (!serviceType || !mode) {
    return NextResponse.json(
      { error: "serviceType and mode are required" },
      { status: 400 }
    );
  }

  try {
    const result = addService(name, serviceType, mode, options);
    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add service" },
      { status: 500 }
    );
  }
}
