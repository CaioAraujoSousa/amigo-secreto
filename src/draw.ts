export type DrawParticipant = {
  id: string;
  name: string;
  phone: string;
};

export type DrawRestriction = {
  id: string;
  giverId: string;
  receiverId: string;
};

// Embaralha uma lista sem modificar a original.
function shuffle<T>(items: T[]): T[] {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

export function drawSecretFriend(
  participants: DrawParticipant[],
  restrictions: DrawRestriction[],
): Record<string, string> | null {
  if (participants.length < 2) {
    return null;
  }

  const assignments: Record<string, string> = {};
  const usedReceivers = new Set<string>();

  // Organiza as restrições para facilitar a consulta.
  const blockedPairs = new Set(
    restrictions.map((r) => `${r.giverId}:${r.receiverId}`),
  );

  // Embaralha a ordem dos participantes.
  const givers = shuffle(participants);

  function assign(index: number): boolean {
    // Todos receberam um amigo secreto.
    if (index === givers.length) {
      return true;
    }

    const giver = givers[index];

    // Lista de pessoas que podem ser sorteadas.
    const availableReceivers = shuffle(
      participants.filter((receiver) => {
        const isSelf = receiver.id === giver.id;
        const alreadyUsed = usedReceivers.has(receiver.id);
        const isBlocked = blockedPairs.has(`${giver.id}:${receiver.id}`);

        return !isSelf && !alreadyUsed && !isBlocked;
      }),
    );

    for (const receiver of availableReceivers) {
      assignments[giver.id] = receiver.id;
      usedReceivers.add(receiver.id);

      // Tenta realizar o próximo sorteio.
      if (assign(index + 1)) {
        return true;
      }

      // Se não funcionar, desfaz a escolha e tenta outra.
      delete assignments[giver.id];
      usedReceivers.delete(receiver.id);
    }

    return false;
  }

  const success = assign(0);

  return success ? assignments : null;
}
