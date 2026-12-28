// Dependency-free helpers shared with the client.
export const isSearching = (status: string) => ["queued", "analyzing", "matching"].includes(status);
