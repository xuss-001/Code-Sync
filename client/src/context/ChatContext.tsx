import { ChatContext as ChatContextType, ChatMessage } from "@/types/chat"
import { SocketEvent } from "@/types/socket"
import {
    ReactNode,
    createContext,
    useCallback,
    useContext,
    useEffect,
    useState,
} from "react"
import { useSocket } from "./SocketContext"

const ChatContext = createContext<ChatContextType | null>(null)

export const useChatRoom = (): ChatContextType => {
    const context = useContext(ChatContext)
    if (!context) {
        throw new Error("useChatRoom must be used within a ChatContextProvider")
    }
    return context
}

function ChatContextProvider({ children }: { children: ReactNode }) {
    const { socket } = useSocket()
    const [messages, setMessages] = useState<ChatMessage[]>([])
    const [isNewMessage, setIsNewMessage] = useState<boolean>(false)
    const [lastScrollHeight, setLastScrollHeight] = useState<number>(0)

    const handleReceiveMessage = useCallback(
        ({ message }: { message: ChatMessage }) => {
            setMessages((prev) => [...prev, message])
            setIsNewMessage(true)
        },
        [],
    )

    const handleJoinAccepted = useCallback(
        ({
            roomState,
        }: {
            roomState?: {
                chatHistory: ChatMessage[]
            }
        }) => {
            if (roomState?.chatHistory && roomState.chatHistory.length > 0) {
                setMessages(roomState.chatHistory)
            }
        },
        [],
    )

    useEffect(() => {
        socket.on(SocketEvent.RECEIVE_MESSAGE, handleReceiveMessage)
        socket.on(SocketEvent.JOIN_ACCEPTED, handleJoinAccepted)
        return () => {
            socket.off(SocketEvent.RECEIVE_MESSAGE, handleReceiveMessage)
            socket.off(SocketEvent.JOIN_ACCEPTED, handleJoinAccepted)
        }
    }, [socket, handleReceiveMessage, handleJoinAccepted])

    return (
        <ChatContext.Provider
            value={{
                messages,
                setMessages,
                isNewMessage,
                setIsNewMessage,
                lastScrollHeight,
                setLastScrollHeight,
            }}
        >
            {children}
        </ChatContext.Provider>
    )
}

export { ChatContextProvider }
export default ChatContext
