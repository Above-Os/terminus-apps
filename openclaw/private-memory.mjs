// Channel allowlists decide who can talk to the agent. Check the host's
// session record separately, even for the owner speaking in a group.
export default {
  id: "olares-private-memory",
  name: "Olares private memory tools",
  register(api) {
    api.on("before_tool_call", async (event, ctx) => {
      const id = event.toolName === "dispatch_action" ? event.params?.id : event.toolName;
      if (typeof id !== "string" || !["memory_search", "memory_get"].includes(id.split(":").pop())) return;

      const { agentId, sessionKey } = ctx;
      try {
        const entry = sessionKey && await api.runtime.agent.session.getSessionEntryAsync({ agentId, sessionKey });
        if (entry?.chatType === "direct") return;
      } catch {
        // A missing or unreadable session cannot establish a private chat.
      }
      return { block: true, blockReason: "Memory tools are for direct chats only." };
    });
  },
};
