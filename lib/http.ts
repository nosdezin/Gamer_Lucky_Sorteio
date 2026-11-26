import { NextResponse } from "next/server";

export function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Erro inesperado.";
  if (message === "UNAUTHENTICATED") return NextResponse.json({ error: "Faça login para continuar." }, { status: 401 });
  if (message === "FORBIDDEN") return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
  if (message === "Sorteio não encontrado ou já finalizado." || message === "Este sorteio não está disponível.") {
    return NextResponse.json({ error: message }, { status: 409 });
  }
  console.error("API request failed", error);
  return NextResponse.json({ error: "Não foi possível concluir a operação." }, { status: 500 });
}

export function validationError() {
  return NextResponse.json({ error: "Dados inválidos. Confira os campos e tente novamente." }, { status: 400 });
}
