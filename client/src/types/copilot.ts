export interface ICopilotContext {
    setInput: (input: string) => void
    output: string
    isRunning: boolean
    isCancelled: boolean
    generateCode: () => void
    cancelGeneration: () => void
}
