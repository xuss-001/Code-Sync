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
    const [isRunning, setIsRunning] = useState<boolean>(false)
    const [isCancelled, setIsCancelled] = useState<boolean>(false)
    const abortControllerRef = useRef<AbortController | null>(null)
    const timeoutRef = useRef<number | null>(null)
    const isRunningRef = useRef<boolean>(false)

    const clearTimeoutRef = () => {
        if (timeoutRef.current !== null) {
            clearTimeout(timeoutRef.current)
            timeoutRef.current = null
        }
    }

    const dismissCopilotToast = () => {
        toast.dismiss(COPILOT_TOAST_ID)
    }

    const cancelGeneration = useCallback(() => {
        const controller = abortControllerRef.current
        if (!controller) return

        controller.abort()
        abortControllerRef.current = null
        clearTimeoutRef()
        isRunningRef.current = false
        setIsCancelled(true)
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

            setIsCancelled(false)
            dismissCopilotToast()
            toast.loading("Generating code...", { id: COPILOT_TOAST_ID })
            setIsRunning(true)
            isRunningRef.current = true

            const controller = new AbortController()
            abortControllerRef.current = controller

            timeoutRef.current = window.setTimeout(() => {
                if (abortControllerRef.current === controller) {
                    controller.abort()
                    abortControllerRef.current = null
                    isRunningRef.current = false
                    dismissCopilotToast()
                    toast.error("Generation timed out. Please try again.", {
                        id: "copilot-timeout",
                    })
                    setIsRunning(false)
                    setIsCancelled(true)
                }
            }, GENERATION_TIMEOUT_MS)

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
                },
            )

            clearTimeoutRef()

            if (abortControllerRef.current === controller) {
                abortControllerRef.current = null
                isRunningRef.current = false
                dismissCopilotToast()
                if (response.data) {
                    toast.success("Code generated successfully", {
                        id: "copilot-success",
                    })
                    const code = response.data
                    if (code) setOutput(code)
                }
                setIsRunning(false)
            }
        } catch (error: unknown) {
            clearTimeoutRef()

            const isCancelledError =
                (error instanceof Error && error.name === "CanceledError") ||
                (error instanceof Error &&
                    (error as { code?: string }).code === "ERR_CANCELED") ||
                (error instanceof Error && error.message === "canceled") ||
                (error instanceof DOMException && error.name === "AbortError")

            if (isCancelledError) {
                return
            }

            abortControllerRef.current = null
            isRunningRef.current = false
            dismissCopilotToast()
            console.error(error)
            setIsRunning(false)
            toast.error("Failed to generate the code", { id: "copilot-error" })
        }
    }, [input, cancelGeneration])

    return (
        <CopilotContext.Provider
            value={{
                setInput,
                output,
                isRunning,
                isCancelled,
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
