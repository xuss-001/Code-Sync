export interface ICopilotContext {
    setInput: (input: string) => void
    output: string
    outputCode: string
    isRunning: boolean
    generateCode: () => void
    cancelGeneration: () => void
}
