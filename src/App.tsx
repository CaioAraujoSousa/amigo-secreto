import { useEffect, useState, type FormEvent } from "react";
import "./App.css";
import { supabase } from "./lib/supabase";

type Participant = {
  id: string;
  name: string;
  phone: string;
};

type Restriction = {
  id: string;
  giverId: string;
  receiverId: string;
  mutual: boolean;
};

type DrawnParticipant = {
  participantId: string;
  name: string;
  phone: string;
  accessToken: string;
};

function createRevealUrl(accessToken: string): string {
  const url = new URL(window.location.href);

  url.search = "";
  url.hash = "";
  url.searchParams.set("token", accessToken);

  return url.toString();
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");

  // Já vem com o código do país (55 + DDD + número)
  if (
    digits.startsWith("55") &&
    (digits.length === 12 || digits.length === 13)
  ) {
    return digits;
  }

  // DDD + número (10 ou 11 dígitos): acrescenta o 55 do Brasil
  return `55${digits}`;
}

function createWhatsAppUrl(
  participant: DrawnParticipant,
  eventName: string,
): string {
  const message =
    `Olá, ${participant.name}! 🎁 Você está no amigo secreto "${eventName}". ` +
    `Descubra quem você tirou neste link (é pessoal, não compartilhe): ` +
    createRevealUrl(participant.accessToken);

  return `https://wa.me/${normalizePhone(participant.phone)}?text=${encodeURIComponent(message)}`;
}

function formatGiftRange(
  min: number | null,
  max: number | null,
): string | null {
  const money = (value: number) =>
    value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  if (min !== null && max !== null)
    return `Entre ${money(min)} e ${money(max)}`;
  if (max !== null) return `Até ${money(max)}`;
  if (min !== null) return `A partir de ${money(min)}`;
  return null;
}

function App() {
  function addRestriction() {
    if (!giverId || !receiverId) {
      setMessage("Selecione os dois participantes.");
      return;
    }

    if (giverId === receiverId) {
      setMessage("Uma pessoa não pode ser impedida de tirar a si mesma.");
      return;
    }

    const alreadyExists = restrictions.some(
      (restriction) =>
        (restriction.giverId === giverId &&
          restriction.receiverId === receiverId) ||
        (restriction.giverId === receiverId &&
          restriction.receiverId === giverId &&
          (restriction.mutual || restrictionMutual)),
    );

    if (alreadyExists) {
      setMessage("Essa restrição já existe ou já está contemplada.");
      return;
    }

    setRestrictions((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        giverId,
        receiverId,
        mutual: restrictionMutual,
      },
    ]);

    setGiverId("");
    setReceiverId("");
    setRestrictionMutual(false);
    setMessage("");
  }

  function removeRestriction(id: string) {
    setRestrictions((current) =>
      current.filter((restriction) => restriction.id !== id),
    );
  }

  function getParticipantName(id: string) {
    return (
      participants.find((participant) => participant.id === id)?.name ?? ""
    );
  }

  const [screen, setScreen] = useState<"home" | "create" | "config" | "manage">(
    "home",
  );

  const [revealToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get("token"),
  );

  const [revealStatus, setRevealStatus] = useState<
    "loading" | "success" | "error"
  >("loading");

  const [revealEventName, setRevealEventName] = useState("");
  const [receiverName, setReceiverName] = useState("");
  const [revealMessage, setRevealMessage] = useState("");
  const [revealGiftMin, setRevealGiftMin] = useState<number | null>(null);
  const [revealGiftMax, setRevealGiftMax] = useState<number | null>(null);

  const [eventName, setEventName] = useState("");
  const [participantName, setParticipantName] = useState("");
  const [participantPhone, setParticipantPhone] = useState("");

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [message, setMessage] = useState("");

  const [isSaving, setIsSaving] = useState(false);
  const [eventId, setEventId] = useState<string | null>(null);
  const [organizerToken, setOrganizerToken] = useState<string | null>(null);
  const [drawnParticipants, setDrawnParticipants] = useState<
    DrawnParticipant[]
  >([]);
  const [isDrawing, setIsDrawing] = useState(false);

  const [sentIds, setSentIds] = useState<string[]>([]);

  const [giftMin, setGiftMin] = useState("");
  const [giftMax, setGiftMax] = useState("");
  const [revealDate, setRevealDate] = useState("");
  const [restrictions, setRestrictions] = useState<Restriction[]>([]);

  const [giverId, setGiverId] = useState("");
  const [receiverId, setReceiverId] = useState("");
  const [restrictionMutual, setRestrictionMutual] = useState(false);

  function addParticipant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const name = participantName.trim();
    const phone = participantPhone.replace(/\D/g, "");

    if (!name || !phone) {
      setMessage("Preencha o nome e o telefone.");
      return;
    }

    if (phone.length < 10 || phone.length > 13) {
      setMessage("Informe um número de telefone válido com DDD.");
      return;
    }

    const phoneAlreadyExists = participants.some(
      (participant) => participant.phone === phone,
    );

    if (phoneAlreadyExists) {
      setMessage("Esse número já foi cadastrado.");
      return;
    }

    const newParticipant: Participant = {
      id: crypto.randomUUID(),
      name,
      phone,
    };

    setParticipants((currentParticipants) => [
      ...currentParticipants,
      newParticipant,
    ]);

    setParticipantName("");
    setParticipantPhone("");
    setMessage("");
  }
  useEffect(() => {
    if (revealToken === null) return;

    let isActive = true;

    async function loadReveal() {
      try {
        const { data, error } = await supabase.functions.invoke(
          "amigo-secreto-api",
          {
            body: {
              action: "reveal",
              accessToken: revealToken,
            },
          },
        );

        if (error) {
          let serverMessage = "Não foi possível consultar seu resultado.";

          if (error.context instanceof Response) {
            try {
              const responseData = (await error.context.clone().json()) as {
                error?: string;
              };

              if (typeof responseData.error === "string") {
                serverMessage = responseData.error;
              }
            } catch {
              // Mantém a mensagem padrão caso a resposta não seja JSON.
            }
          }

          if (!isActive) return;

          setRevealMessage(serverMessage);
          setRevealStatus("error");
          return;
        }

        if (
          !data ||
          typeof data.eventName !== "string" ||
          typeof data.receiverName !== "string"
        ) {
          throw new Error("O servidor retornou um resultado inválido.");
        }

        if (!isActive) return;

        setRevealEventName(data.eventName);
        setReceiverName(data.receiverName);
        setRevealGiftMin(data.giftMin != null ? Number(data.giftMin) : null);
        setRevealGiftMax(data.giftMax != null ? Number(data.giftMax) : null);
        setRevealStatus("success");
      } catch (error) {
        if (!isActive) return;

        setRevealMessage(
          error instanceof Error
            ? error.message
            : "Ocorreu um erro ao consultar seu resultado.",
        );

        setRevealStatus("error");
      }
    }

    void loadReveal();

    return () => {
      isActive = false;
    };
  }, [revealToken]);

  useEffect(() => {
    if (drawnParticipants.length === 0) return;

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [drawnParticipants]);

  function removeParticipant(id: string) {
    setParticipants((currentParticipants) =>
      currentParticipants.filter((participant) => participant.id !== id),
    );

    setRestrictions((currentRestrictions) =>
      currentRestrictions.filter(
        (restriction) =>
          restriction.giverId !== id && restriction.receiverId !== id,
      ),
    );

    setMessage("");
  }

  function goToCreate() {
    // Limpa os dados do evento anterior
    setEventName("");
    setParticipantName("");
    setParticipantPhone("");

    setParticipants([]);
    setRestrictions([]);

    setGiftMin("");
    setGiftMax("");
    setRevealDate("");

    setGiverId("");
    setReceiverId("");
    setRestrictionMutual(false);

    setEventId(null);
    setOrganizerToken(null);
    setDrawnParticipants([]);

    setMessage("");
    setScreen("create");
  }

  function goToHome() {
    if (
      drawnParticipants.length > 0 &&
      !window.confirm(
        "Se você sair agora, perderá os links do sorteio e precisará sortear de novo. Deseja sair mesmo assim?",
      )
    ) {
      return;
    }

    setScreen("home");
    setMessage("");
  }

  async function handleSaveEvent() {
    if (giftMin && giftMax && Number(giftMin) > Number(giftMax)) {
      setMessage("O valor mínimo não pode ser maior que o máximo.");
      return;
    }

    setIsSaving(true);
    setMessage("");

    try {
      // Gera identificadores novos para cada evento.
      const participantIds = new Map(
        participants.map((participant) => [
          participant.id,
          crypto.randomUUID(),
        ]),
      );

      const { data, error } = await supabase.functions.invoke(
        "amigo-secreto-api",
        {
          body: {
            eventName,
            participants: participants.map(({ id, name, phone }) => ({
              id: participantIds.get(id)!,
              name,
              phone,
            })),
            giftMin: giftMin ? Number(giftMin) : null,
            giftMax: giftMax ? Number(giftMax) : null,
            revealDate: revealDate || null,
            restrictions: restrictions.flatMap(
              ({ giverId, receiverId, mutual }) => {
                const newGiverId = participantIds.get(giverId)!;
                const newReceiverId = participantIds.get(receiverId)!;

                return mutual
                  ? [
                      { giverId: newGiverId, receiverId: newReceiverId },
                      { giverId: newReceiverId, receiverId: newGiverId },
                    ]
                  : [{ giverId: newGiverId, receiverId: newReceiverId }];
              },
            ),
          },
        },
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setEventId(data.eventId);
      setOrganizerToken(data.organizerToken);
      setMessage("Evento salvo com sucesso!");
      setScreen("manage");
    } catch (error) {
      console.error("Erro ao salvar evento:", error);

      if (
        error &&
        typeof error === "object" &&
        "context" in error &&
        error.context instanceof Response
      ) {
        const response = error.context.clone();
        const details = await response.text();

        console.error("Detalhes da resposta:", details);

        try {
          const parsed = JSON.parse(details);
          setMessage(parsed.error || details);
        } catch {
          setMessage(details || "Erro ao salvar o evento.");
        }
      } else {
        setMessage(
          error instanceof Error
            ? error.message
            : "Não foi possível salvar o evento.",
        );
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDraw() {
    if (!eventId || !organizerToken) {
      setMessage(
        "Não foi possível identificar o evento. Tente criá-lo novamente.",
      );
      return;
    }

    setIsDrawing(true);
    setMessage("");

    try {
      const { data, error } = await supabase.functions.invoke(
        "amigo-secreto-api",
        {
          body: {
            action: "draw",
            eventId,
            organizerToken,
          },
        },
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      if (!Array.isArray(data?.participants)) {
        throw new Error("O servidor não retornou os participantes do sorteio.");
      }

      setDrawnParticipants(data.participants);
      setMessage("Sorteio realizado com sucesso!");
    } catch (error) {
      console.error("Erro ao realizar sorteio:", error);

      if (
        error &&
        typeof error === "object" &&
        "context" in error &&
        error.context instanceof Response
      ) {
        const details = await error.context.clone().text();

        console.error("Detalhes da resposta:", details);

        try {
          const parsed = JSON.parse(details);
          setMessage(parsed.error || details);
        } catch {
          setMessage(details || "Não foi possível realizar o sorteio.");
        }
      } else {
        setMessage(
          error instanceof Error
            ? error.message
            : "Não foi possível realizar o sorteio.",
        );
      }
    } finally {
      setIsDrawing(false);
    }
  }

  if (revealToken !== null) {
    return (
      <main className="reveal-page">
        <section className="reveal-card">
          <div className="reveal-icon">🎁</div>

          <h1>Amigo Secreto</h1>

          {revealStatus === "loading" && (
            <p>Estamos consultando seu resultado...</p>
          )}

          {revealStatus === "error" && (
            <div>
              <h2>Não foi possível revelar</h2>
              <p role="alert">{revealMessage}</p>
            </div>
          )}

          {revealStatus === "success" && (
            <div>
              <p>Seu evento:</p>
              <h2>{revealEventName}</h2>

              <p>Você tirou:</p>

              <h2 className="reveal-name">{receiverName}</h2>
              {formatGiftRange(revealGiftMin, revealGiftMax) && (
                <p>
                  Valor do presente:{" "}
                  <strong>
                    {formatGiftRange(revealGiftMin, revealGiftMax)}
                  </strong>
                </p>
              )}
              <p>Agora é manter o segredo! 🤫</p>
            </div>
          )}
        </section>
      </main>
    );
  }

  if (screen === "create") {
    return (
      <div className="app">
        <header className="header">
          <a href="#" className="logo" onClick={goToHome}>
            <span className="logo-icon">🎁</span>
            <span>Amigo Secreto</span>
          </a>

          <span className="header-label">Simples, divertido e gratuito</span>
        </header>

        <main className="create-container">
          <button className="back-button" onClick={goToHome}>
            ← Voltar ao início
          </button>

          <div className="create-heading">
            <span className="eyebrow">VAMOS COMEÇAR</span>
            <h1>Crie seu amigo secreto 🎁</h1>
            <p>
              Dê um nome ao seu evento e adicione as pessoas que participarão do
              sorteio.
            </p>
          </div>

          <div className="create-card">
            <div className="form-section">
              <label htmlFor="eventName">Nome do evento</label>

              <input
                id="eventName"
                type="text"
                placeholder="Ex.: Amigo Secreto da Família"
                value={eventName}
                onChange={(event) => setEventName(event.target.value)}
                maxLength={60}
              />
            </div>

            <div className="participants-heading">
              <div>
                <h2>Participantes</h2>
                <p>Adicione o nome e o WhatsApp de cada pessoa.</p>
              </div>

              <span className="participant-count">
                {participants.length}{" "}
                {participants.length === 1 ? "pessoa" : "pessoas"}
              </span>
            </div>

            <form onSubmit={addParticipant} className="participant-form">
              <div className="form-section">
                <label htmlFor="participantName">Nome do participante</label>

                <input
                  id="participantName"
                  type="text"
                  placeholder="Ex.: João"
                  value={participantName}
                  onChange={(event) => setParticipantName(event.target.value)}
                  maxLength={60}
                />
              </div>

              <div className="form-section">
                <label htmlFor="participantPhone">WhatsApp com DDD</label>

                <input
                  id="participantPhone"
                  type="tel"
                  placeholder="Ex.: 999999999"
                  value={participantPhone}
                  onChange={(event) => setParticipantPhone(event.target.value)}
                />
              </div>

              <button type="submit" className="add-button">
                + Adicionar participante
              </button>
            </form>

            {message && <p className="form-message">{message}</p>}

            <div className="participants-list">
              {participants.map((participant) => (
                <div className="participant-item" key={participant.id}>
                  <div className="participant-avatar">
                    {participant.name.charAt(0).toUpperCase()}
                  </div>

                  <div className="participant-info">
                    <strong>{participant.name}</strong>
                    <span>{participant.phone}</span>
                  </div>

                  <button
                    type="button"
                    className="remove-button"
                    onClick={() => removeParticipant(participant.id)}
                    aria-label={`Remover ${participant.name}`}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <div className="create-footer">
              <span>
                {participants.length < 2
                  ? "Adicione pelo menos 2 participantes para continuar."
                  : "Tudo certo! Você já pode avançar para a próxima etapa."}
              </span>

              <button
                className="continue-button"
                disabled={!eventName.trim() || participants.length < 2}
                onClick={() => {
                  setMessage("");
                  setScreen("config");
                }}
              >
                Continuar →
              </button>
            </div>
          </div>
        </main>

        <footer className="footer">
          <span>🎁 Amigo Secreto</span>
          <span>Feito para compartilhar bons momentos.</span>
        </footer>
      </div>
    );
  }

  if (screen === "config") {
    return (
      <div className="app">
        <header className="header">
          <a href="#" className="logo" onClick={goToHome}>
            <span className="logo-icon">🎁</span>
            <span>Amigo Secreto</span>
          </a>
          <span className="header-label">Simples, divertido e gratuito</span>
        </header>

        <main className="create-container">
          <button className="back-button" onClick={() => setScreen("create")}>
            ← Voltar aos participantes
          </button>

          <button className="back-button" onClick={goToHome}>
            ← Voltar ao início
          </button>

          <div className="create-heading">
            <span className="eyebrow">ETAPA 2 DE 3</span>
            <h1>Configure seu sorteio 🎲</h1>
            <p>Defina as condições e as regras do seu amigo secreto.</p>
          </div>

          <div className="create-card">
            <div className="form-section">
              <label>Nome do evento</label>
              <input value={eventName} disabled />
            </div>

            <div className="participants-heading">
              <div>
                <h2>Valor do presente</h2>
                <p>Defina uma faixa de preço, se desejar.</p>
              </div>
            </div>

            <div className="participant-form">
              <div className="form-section">
                <label htmlFor="giftMin">Valor mínimo (R$)</label>
                <input
                  id="giftMin"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Ex.: 50"
                  value={giftMin}
                  onChange={(e) => setGiftMin(e.target.value)}
                />
              </div>

              <div className="form-section">
                <label htmlFor="giftMax">Valor máximo (R$)</label>
                <input
                  id="giftMax"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Ex.: 100"
                  value={giftMax}
                  onChange={(e) => setGiftMax(e.target.value)}
                />
              </div>
            </div>

            <div className="participants-heading">
              <div>
                <h2>Liberar resultados em</h2>
                <p>
                  Os participantes só veem quem tiraram a partir desta data.
                  Deixe em branco para liberar na hora.
                </p>
              </div>
            </div>

            <div className="form-section">
              <label htmlFor="revealDate">Data (opcional)</label>
              <input
                id="revealDate"
                type="date"
                value={revealDate}
                onChange={(e) => setRevealDate(e.target.value)}
                min={new Date().toLocaleDateString("en-CA")}
              />
            </div>

            <div className="participants-heading">
              <div>
                <h2>Restrições do sorteio</h2>
                <p>Escolha quem não pode tirar determinada pessoa.</p>
              </div>
            </div>

            <div className="restriction-form">
              <div className="form-section">
                <label htmlFor="giver">Quem não pode tirar?</label>
                <select
                  id="giver"
                  value={giverId}
                  onChange={(e) => setGiverId(e.target.value)}
                >
                  <option value="">Selecione uma pessoa</option>
                  {participants.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-section">
                <label htmlFor="receiver">Quem ela não pode tirar?</label>
                <select
                  id="receiver"
                  value={receiverId}
                  onChange={(e) => setReceiverId(e.target.value)}
                >
                  <option value="">Selecione uma pessoa</option>
                  {participants
                    .filter((p) => p.id !== giverId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </div>

              <label className="restriction-mutual-option">
                <input
                  type="checkbox"
                  checked={restrictionMutual}
                  onChange={(e) => setRestrictionMutual(e.target.checked)}
                />
                Impedir que um tire o outro também
              </label>

              <button
                type="button"
                className="add-button"
                onClick={addRestriction}
              >
                + Adicionar restrição
              </button>
            </div>

            {message && <p className="form-message">{message}</p>}

            <div className="restriction-list">
              {restrictions.map((restriction) => (
                <div className="restriction-item" key={restriction.id}>
                  <span>
                    <strong>{getParticipantName(restriction.giverId)}</strong>
                    {" não pode tirar "}
                    <strong>
                      {getParticipantName(restriction.receiverId)}
                    </strong>

                    {restriction.mutual && <>{" (e vice-versa)"}</>}
                  </span>

                  <button
                    className="remove-button"
                    onClick={() => removeRestriction(restriction.id)}
                    aria-label="Remover restrição"
                  >
                    ✕
                  </button>
                </div>
              ))}

              {restrictions.length === 0 && (
                <p className="restriction-empty">
                  Nenhuma restrição adicionada. O sorteio será livre.
                </p>
              )}
            </div>

            <div className="create-footer">
              <span>{participants.length} participantes cadastrados</span>

              <button
                className="btn-primary"
                onClick={handleSaveEvent}
                disabled={isSaving}
              >
                {isSaving ? "Salvando..." : "Salvar e continuar"}
              </button>
            </div>
          </div>
        </main>

        <footer className="footer">
          <span>🎁 Amigo Secreto</span>
          <span>Feito para compartilhar bons momentos.</span>
        </footer>
      </div>
    );
  }

  if (screen === "manage") {
    return (
      <div className="app">
        <header className="header">
          <a href="#" className="logo" onClick={goToHome}>
            <span className="logo-icon">🎁</span>
            <span>Amigo Secreto</span>
          </a>

          <span className="header-label">Gerenciamento do evento</span>
        </header>

        <main className="create-container">
          <button className="back-button" onClick={goToHome}>
            ← Voltar ao início
          </button>
          <div className="create-heading">
            <span className="eyebrow">EVENTO CRIADO</span>
            <h1>{eventName} 🎁</h1>
            <p>Seu evento foi salvo. Agora você pode realizar o sorteio.</p>
          </div>

          <div className="create-card">
            <div className="participants-heading">
              <div>
                <h2>Resumo do evento</h2>
                <p>{participants.length} participantes cadastrados.</p>
              </div>
            </div>

            {message && <p className="form-message">{message}</p>}

            {drawnParticipants.length === 0 ? (
              <>
                <p>
                  Quando estiver tudo pronto, clique abaixo para realizar o
                  sorteio. Essa ação não poderá ser desfeita.
                </p>

                <div className="create-footer">
                  <button
                    className="btn-primary"
                    onClick={handleDraw}
                    disabled={isDrawing}
                  >
                    {isDrawing
                      ? "Realizando sorteio..."
                      : "🎲 Realizar sorteio"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2>Participantes preparados</h2>
                <p>
                  O sorteio foi realizado. Os acessos individuais foram gerados
                  para {drawnParticipants.length} participantes.
                </p>

                <div className="participants-list">
                  {drawnParticipants.map((participant) => (
                    <div
                      className="participant-item"
                      key={participant.participantId}
                    >
                      <div className="participant-avatar">
                        {participant.name.charAt(0).toUpperCase()}
                      </div>

                      <div className="participant-info">
                        <strong>{participant.name}</strong>
                        <span>Sorteio realizado</span>
                      </div>

                      <a
                        href={createWhatsAppUrl(participant, eventName)}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() =>
                          setSentIds((current) =>
                            current.includes(participant.participantId)
                              ? current
                              : [...current, participant.participantId],
                          )
                        }
                      >
                        {sentIds.includes(participant.participantId)
                          ? "✓ Enviado"
                          : "Enviar no WhatsApp"}
                      </a>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </main>

        <footer className="footer">
          <span>🎁 Amigo Secreto</span>
          <span>Feito para compartilhar bons momentos.</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="header">
        <a href="#" className="logo">
          <span className="logo-icon">🎁</span>
          <span>Amigo Secreto</span>
        </a>

        <span className="header-label">Simples, divertido e gratuito</span>
      </header>

      <main>
        <section className="hero">
          <div className="hero-content">
            <span className="eyebrow">✨ A magia está em compartilhar</span>

            <h1>
              Seu amigo secreto,
              <br />
              <span>sem complicação.</span>
            </h1>

            <p>
              Organize seu amigo secreto em poucos minutos. Faça o sorteio
              online e compartilhe os resultados individualmente pelo WhatsApp.
            </p>

            <button className="primary-button" onClick={goToCreate}>
              Criar meu sorteio
              <span>→</span>
            </button>

            <div className="hero-benefits">
              <span>✓ 100% gratuito</span>
              <span>✓ Sem instalar nada</span>
              <span>✓ Sorteio privado</span>
            </div>
          </div>

          <div className="hero-illustration">
            <div className="gift-circle">
              <span>🎁</span>
            </div>

            <div className="floating-card card-one">🎄 É hora de sortear!</div>

            <div className="floating-card card-two">💌 Resultado enviado!</div>
          </div>
        </section>

        <section className="features" id="como-funciona">
          <div className="section-heading">
            <span className="eyebrow">COMO FUNCIONA</span>
            <h2>Organizar nunca foi tão fácil.</h2>
            <p>Três passos para começar a diversão.</p>
          </div>

          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-icon">👥</span>
              <h3>1. Adicione participantes</h3>
              <p>
                Cadastre os nomes e telefones de quem vai participar do amigo
                secreto.
              </p>
            </article>

            <article className="feature-card">
              <span className="feature-icon">🎲</span>
              <h3>2. Faça o sorteio</h3>
              <p>
                Nosso sistema realiza o sorteio de maneira aleatória e mantém os
                resultados secretos.
              </p>
            </article>

            <article className="feature-card">
              <span className="feature-icon">💬</span>
              <h3>3. Compartilhe</h3>
              <p>
                Cada participante recebe seu resultado individualmente pelo
                WhatsApp.
              </p>
            </article>
          </div>
        </section>
      </main>

      <footer className="footer">
        <span>🎁 Amigo Secreto</span>
        <span>Feito para compartilhar bons momentos.</span>
      </footer>
    </div>
  );
}

export default App;
