"use client";

import { useMemo, useState } from "react";
import { RaffleCard } from "@/components/raffle-card";
import { matchesRaffleSearch } from "@/lib/raffle-search";

type SearchRaffle = {
  id: string;
  title: string;
  prize: string;
  description: string;
  platform: string;
  platforms?: string;
  imageUrl: string | null;
  imageAssetId: string | null;
  priceCents: number;
  entryLimit: number;
  entries: { id: string }[];
};

export function RaffleSearch({ raffles }: { raffles: SearchRaffle[] }) {
  const [query, setQuery] = useState("");
  const filteredRaffles = useMemo(
    () => raffles.filter((raffle) => matchesRaffleSearch(raffle, query)),
    [raffles, query],
  );

  return (
    <>
      <div className="raffle-search-section">
        <div className="section-heading">
          <div><p className="eyebrow">ESCOLHA SUA PRÓXIMA AVENTURA</p><h2>Chaves de jogos <span>em destaque</span></h2></div>
          <label className="raffle-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar jogo..."
              aria-label="Buscar sorteios por jogo"
            />
          </label>
        </div>
      {filteredRaffles.length ? (
        <div className="raffle-grid">
          {filteredRaffles.map((raffle) => <RaffleCard key={raffle.id} raffle={raffle} />)}
        </div>
      ) : (
        <div className="empty-card" role="status">
          <span>⌕</span>
          <h3>{query.trim() ? "Nenhum jogo encontrado" : "Novas chaves a caminho"}</h3>
          <p>{query.trim() ? "Tente buscar por outro nome de jogo ou sorteio." : "Estamos preparando os próximos jogos. Volte em breve para descobrir a próxima aventura."}</p>
        </div>
      )}
      </div>
    </>
  );
}
