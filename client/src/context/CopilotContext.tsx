import { ICopilotContext } from "@/types/copilot"
import {
    createContext,
    ReactNode,
    useContext,
    useRef,
    useState,
} from "react"
import toast from "react-hot-toast"
import axiosInstance from "../api/pollinationsApi"

const GENERATION_TIMEOUT_MS = 60000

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

    const clearTimeoutRef = () => {
        if (timeoutRef.current !== null) {
            clearTimeout(timeoutRef.current)
            timeoutRef.current = null
        }
    }

    const cancelGeneration = () => {
        if (!isRunning) return

        if (abortControllerRef.current) {
            abortControllerRef.current.abort()
            abortControllerRef.current = null
        }
        clearTimeoutRef()
        setIsCancelled(true)
        setIsRunning(false)
        toast.dismiss()
        toast("Generation cancelled", { icon: "⏹️" })
    }

    const generateCode = async () => {
        try {
            if (input.length === 0) {
                toast.error("Please write a prompt")
                return
            }

            if (isRunning) {
                cancelGeneration()
                return
            }

            setIsCancelled(false)
            toast.loading("Generating code...")
            setIsRunning(true)

            const controller = new AbortController()
            abortControllerRef.current = controller

            timeoutRef.current = window.setTimeout(() => {
                controller.abort()
                toast.dismiss()
                toast.error("Generation timed out. Please try again.")
                setIsRunning(false)
                setIsCancelled(true)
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

            if (response.data) {
                toast.success("Code generated successfully")
                const code = response.data
                if (code) setOutput(code)
            }
            setIsRunning(false)
            toast.dismiss()
        } catch (error: unknown) {
            clearTimeoutRef()

            if (
                error instanceof Error &&
                error.name === "CanceledError"
            ) {
                return
            }

            if (
                error instanceof Error &&
                (error as { code?: string }).code === "ERR_CANCELED"
            ) {
                return
            }

            if (
                error instanceof Error &&
                error.message === "canceled"
            ) {
                return
            }

            console.error(error)
            setIsRunning(false)
            toast.dismiss()
            toast.error("Failed to generate the code")
        }
    }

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
