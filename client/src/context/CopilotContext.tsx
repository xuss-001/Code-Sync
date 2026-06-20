import { ICopilotContext } from "@/types/copilot"
import {
    createContext,
    ReactNode,
    useCallback,
    useContext,
    useRef,
    useState,
} from "react"
import toast from "react-hot-toast"
import axiosInstance from "../api/pollinationsApi"

const GENERATION_TIMEOUT_MS = 60000
const COPILOT_TOAST_ID = "copilot-generation-toast"

const extractCode = (raw: string): string | null => {
    const trimmed = raw.trim()

    if (!trimmed) return null

    const lower = trimmed.toLowerCase()
    if (lower === "i don't know" || lower === "i don't know.") {
        return null
    }

    const codeBlockRegex = /```[\w]*\n([\s\S]*?)```/
    const match = trimmed.match(codeBlockRegex)
    if (match && match[1]) {
        return match[1].trim()
    }

    const firstBacktick = trimmed.indexOf("```")
    if (firstBacktick !== -1) {
        const afterOpen = trimmed.slice(firstBacktick)
        const afterLang = afterOpen.replace(/^```[\w]*\n/, "")
        const cleaned = afterLang.replace(/```$/, "").trim()
        if (cleaned) return cleaned
    }

    return trimmed
}

const isCancelledError = (error: unknown): boolean => {
    if (error instanceof DOMException && error.name === "AbortError") {
        return true
    }
    if (error instanceof Error) {
        if (error.name === "CanceledError") return true
        if (error.message === "canceled") return true
        const errWithCode = error as { code?: string }
        if (errWithCode.code === "ERR_CANCELED") return true
        if (errWithCode.code === "ECONNABORTED") return true
    }
    return false
}

const isTimeoutError = (error: unknown): boolean => {
    if (error instanceof Error) {
        const errWithCode = error as { code?: string }
        if (errWithCode.code === "ECONNABORTED" && /timeout/i.test(error.message)) {
            return true
        }
        if (/timeout/i.test(error.message)) {
            return true
        }
    }
    return false
}

const CopilotContext = createContext<ICopilotContext | null>(null)

// eslint-disable-next-line react-refresh/only-export-components
export const useCopilot = () => {
    const context = useContext(CopilotContext)
    if (context === null) {
        throw new Error(
            "useCopilot must be used within a CopilotContextProvider",
        )
    }
    return context
}

const CopilotContextProvider = ({ children }: { children: ReactNode }) => {
    const [input, setInput] = useState<string>("")
    const [output, setOutput] = useState<string>("")
    const [outputCode, setOutputCode] = useState<string>("")
    const [isRunning, setIsRunning] = useState<boolean>(false)
    const abortControllerRef = useRef<AbortController | null>(null)
    const isRunningRef = useRef<boolean>(false)

    const dismissCopilotToast = () => {
        toast.dismiss(COPILOT_TOAST_ID)
    }

    const cancelGeneration = useCallback(() => {
        const controller = abortControllerRef.current
        if (!controller) return

        controller.abort()
        abortControllerRef.current = null
        isRunningRef.current = false
        setIsRunning(false)
        dismissCopilotToast()
        toast("Generation cancelled", { icon: "⏹️", id: "copilot-cancel" })
    }, [])

    const generateCode = useCallback(async () => {
        try {
            if (input.length === 0) {
                toast.error("Please write a prompt")
                return
            }

            if (isRunningRef.current) {
                cancelGeneration()
                return
            }

            dismissCopilotToast()
            toast.loading("Generating code...", { id: COPILOT_TOAST_ID })
            setIsRunning(true)
            isRunningRef.current = true

            const controller = new AbortController()
            abortControllerRef.current = controller

            const response = await axiosInstance.post(
                "/",
                {
                    messages: [
                        {
                            role: "system",
                            content:
                                "You are a code generator copilot for project named Code Sync. Generate code based on the given prompt without any explanation. Return only the code, formatted in Markdown using the appropriate language syntax (e.g., js for JavaScript, py for Python). Do not include any additional text or explanations. If you don't know the answer, respond with 'I don't know'.",
                        },
                        {
                            role: "user",
                            content: input,
                        },
                    ],
                    model: "mistral",
                    private: true,
                },
                {
                    signal: controller.signal,
                    timeout: GENERATION_TIMEOUT_MS,
                },
            )

            if (abortControllerRef.current !== controller) return

            abortControllerRef.current = null
            isRunningRef.current = false
            dismissCopilotToast()

            const rawCode = response.data
            const code = typeof rawCode === "string" ? extractCode(rawCode) : null

            if (!code) {
                setOutput("")
                setOutputCode("")
                toast.error("Could not generate valid code. Please try a different prompt.", {
                    id: "copilot-error",
                })
                setIsRunning(false)
                return
            }

            setOutput(typeof rawCode === "string" ? rawCode : code)
            setOutputCode(code)
            toast.success("Code generated successfully", {
                id: "copilot-success",
            })
            setIsRunning(false)
        } catch (error: unknown) {
            if (isCancelledError(error)) {
                if (isTimeoutError(error)) {
                    abortControllerRef.current = null
                    isRunningRef.current = false
                    setIsRunning(false)
                    dismissCopilotToast()
                    toast.error("Generation timed out. Please try again.", {
                        id: "copilot-timeout",
                    })
                }
                return
            }

            abortControllerRef.current = null
            isRunningRef.current = false
            setIsRunning(false)
            dismissCopilotToast()
            console.error(error)
            toast.error("Failed to generate the code", { id: "copilot-error" })
        }
    }, [input, cancelGeneration])

    return (
        <CopilotContext.Provider
            value={{
                setInput,
                output,
                outputCode,
                isRunning,
                generateCode,
                cancelGeneration,
            }}
        >
            {children}
        </CopilotContext.Provider>
    )
}

export { CopilotContextProvider }
export default CopilotContext
