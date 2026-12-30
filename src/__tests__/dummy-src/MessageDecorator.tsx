import React from "react";
import { registerComponent } from "./container";

const MessageDecorator = registerComponent(
  "MessageDecorator",
  ["useDecoratedMessage"],
  ({ useDecoratedMessage }) =>
    function MessageDecorator({ message }: { message: string }) {
      const decoratedMessage = useDecoratedMessage(message);

      return <p>{decoratedMessage}</p>;
    },
);

export default MessageDecorator;
